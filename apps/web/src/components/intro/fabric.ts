/**
 * The fabric: noise-displaced threads that settle into a 32×32 weave, then a
 * veil that sweeps across with a moonlit hem. WebGL first, Canvas 2D fallback.
 */

export type FabricState = { weave: number; veil: number; time: number };

const VERT = `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;

function frag(octaves: number) {
  return `precision mediump float;
uniform vec2 r;uniform float t,weave,veil;
uniform vec3 cInk,cWeave,cMoon;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<${octaves};i++){v+=a*n(p);p*=2.03;a*=.5;}return v;}
void main(){
vec2 uv=gl_FragCoord.xy/r;
vec2 p=(gl_FragCoord.xy-.5*r)/min(r.x,r.y);
float s=1.-weave;
vec2 d=vec2(fbm(p*1.7+vec2(t*.07,0.))-.5,fbm(p*1.7+vec2(3.1,-t*.06))-.5);
vec2 q=p+d*(.55*s+.025);
float cells=32.;
vec2 g=q*cells*.62;
vec2 fg=fract(g)-.5;
float th=.11+.05*s;
float hz=smoothstep(th,th*.35,abs(fg.y));
float vt=smoothstep(th,th*.35,abs(fg.x));
float chk=mod(floor(g.x)+floor(g.y),2.);
float over=mix(hz*(1.-vt*.55)+vt*.45,vt*(1.-hz*.55)+hz*.45,chk);
float e=min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y));
float reach=weave*.62;
float shown=smoothstep(reach,reach-.12,e+.04*fbm(p*4.+t*.1));
float sparkle=pow(fbm(g*.35+t*.15),3.)*1.4;
vec3 thread=mix(cWeave*1.9,cMoon,.18+.5*sparkle);
vec3 col=cInk+thread*over*shown*.9;
float fold=fbm(vec2(p.x*1.6+t*.05,p.y*.6-t*.03));
float folds=.5+.5*sin(p.x*5.5+fold*6.+t*.25);
float edge=veil*1.35-.18+.07*sin(uv.y*7.+t*.8)+.05*fbm(vec2(uv.y*3.,t*.2));
float cover=smoothstep(edge,edge-.06,uv.x);
vec3 cloth=mix(cInk*1.2,cWeave*1.6,folds);
cloth+=cMoon*pow(folds,8.)*.12;
cloth+=thread*over*.08;
col=mix(col,cloth,cover);
float hem=exp(-abs(uv.x-edge+.03)*70.)*step(.001,veil)*step(veil,.999);
col+=cMoon*hem*.9;
float vig=smoothstep(1.25,.2,length(p));
col*=.55+.45*vig;
gl_FragColor=vec4(col,1.);
}`;
}

function hex3(c: string): [number, number, number] {
  const v = parseInt(c.slice(1), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

export type FabricRenderer = { render: (s: FabricState) => void; resize: () => void; dispose: () => void; kind: "webgl" | "2d" };

export function createFabric(
  canvas: HTMLCanvasElement,
  colors: { ink: string; weave: string; moon: string },
  opts: { light: boolean },
): FabricRenderer {
  const dprCap = opts.light ? 1.25 : 2;
  const resizeTo = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };
  resizeTo();

  const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
  if (gl) {
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      return s;
    };
    try {
      const prog = gl.createProgram()!;
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, frag(opts.light ? 3 : 5)));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("link");
      gl.useProgram(prog);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, "p");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const u = (n: string) => gl.getUniformLocation(prog, n);
      const uR = u("r"),
        uT = u("t"),
        uW = u("weave"),
        uV = u("veil");
      gl.uniform3fv(u("cInk"), hex3(colors.ink));
      gl.uniform3fv(u("cWeave"), hex3(colors.weave));
      gl.uniform3fv(u("cMoon"), hex3(colors.moon));
      return {
        kind: "webgl",
        resize: resizeTo,
        render: (s) => {
          gl.viewport(0, 0, canvas.width, canvas.height);
          gl.uniform2f(uR, canvas.width, canvas.height);
          gl.uniform1f(uT, s.time);
          gl.uniform1f(uW, s.weave);
          gl.uniform1f(uV, s.veil);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        },
        dispose: () => {
          gl.deleteProgram(prog);
          gl.deleteBuffer(buf);
          gl.getExtension("WEBGL_lose_context")?.loseContext();
        },
      };
    } catch {
      /* fall through to 2D */
    }
  }

  const ctx = canvas.getContext("2d")!;
  return {
    kind: "2d",
    resize: resizeTo,
    render: (s) => {
      const { width: w, height: h } = canvas;
      ctx.fillStyle = colors.ink;
      ctx.fillRect(0, 0, w, h);
      const n = 32;
      const step = Math.min(w, h) / (n * 0.62);
      ctx.lineWidth = Math.max(1, step * 0.18);
      const reach = s.weave;
      for (let i = -n; i < n * 3; i++) {
        const x = w / 2 + (i - n) * step * 0.5;
        const y = h / 2 + (i - n) * step * 0.5;
        const wob = (1 - s.weave) * step * 2 * Math.sin(i * 0.7 + s.time * 0.6);
        ctx.strokeStyle = colors.weave;
        ctx.globalAlpha = 0.9 * reach;
        ctx.beginPath();
        ctx.moveTo(x + wob, 0);
        ctx.lineTo(x - wob, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, y + wob);
        ctx.lineTo(w, y - wob);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (s.veil > 0) {
        const edge = w * (s.veil * 1.35 - 0.18);
        const g = ctx.createLinearGradient(0, 0, Math.max(1, edge), 0);
        g.addColorStop(0, colors.ink);
        g.addColorStop(0.7, colors.weave);
        g.addColorStop(1, colors.weave);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, Math.max(0, edge), h);
        if (s.veil < 1) {
          ctx.fillStyle = colors.moon;
          ctx.globalAlpha = 0.8;
          ctx.fillRect(edge - 1, 0, 2, h);
          ctx.globalAlpha = 1;
        }
      }
    },
    dispose: () => {},
  };
}

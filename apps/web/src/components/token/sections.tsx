import { copy } from "@qcloak/config";
import { Icon, type IconName } from "@/components/shell/icons";

const T = copy.token;
const productIcon: Record<1 | 2 | 3, IconName> = { 1: "alerts", 2: "priority", 3: "watch" };

/** The three services $TICKER pays for. Static: prices are read live elsewhere. */
export function ProductCards() {
  return (
    <section aria-labelledby="products" className="mt-12">
      <div className="max-w-2xl">
        <h2 id="products" className="text-[1.7rem] font-light">
          {T.products.title}
        </h2>
        <p className="mt-2 leading-relaxed text-mist/70">{T.products.body}</p>
      </div>
      <ol className="mt-6 grid gap-4 md:grid-cols-3">
        {T.products.items.map((p) => (
          <li key={p.id} className="card group relative flex flex-col overflow-hidden p-5 sm:p-6">
            <span aria-hidden className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-moon/50 to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
            <div className="flex items-center justify-between">
              <span className="flex size-11 items-center justify-center rounded-xl border border-seam-strong bg-weave-2 text-moon">
                {Icon[productIcon[p.id]]("size-5")}
              </span>
              <span className="font-mono text-xs text-shade">0{p.id}</span>
            </div>
            <h3 className="mt-4 text-xl font-normal">{p.name}</h3>
            <p className="mt-1 text-sm font-medium text-moon/90">{p.short}</p>
            <p className="mt-3 text-sm leading-relaxed text-mist/70">{p.body}</p>
            <p className="mt-auto pt-4 font-mono text-xs text-shade">{T.products.unit}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function WhoTable() {
  return (
    <section className="card mt-6 overflow-hidden" aria-labelledby="who">
      <h2 id="who" className="p-5 text-xl font-normal sm:p-7">
        {T.who}
      </h2>
      {/* Stacked rows on small screens, a table from md up. */}
      <ul className="divide-y divide-seam border-t border-seam md:hidden">
        {T.whoRows.map((r, i) => (
          <li key={i} className="space-y-1.5 px-5 py-4 text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold">{r[0]}</span>
              <span className="text-xs text-shade">{r[1]}</span>
            </div>
            <p className="text-moon/90">
              <span className="sr-only">{T.whoCols[2]}: </span>
              {r[2]}
            </p>
            <p className="text-mist/65">
              <span className="text-shade">{T.whoCols[3]}: </span>
              {r[3]}
            </p>
          </li>
        ))}
      </ul>
      <table className="hidden w-full text-left text-sm md:table">
        <thead className="border-y border-seam bg-ink/40 text-xs uppercase tracking-wider text-shade">
          <tr>
            {T.whoCols.map((c) => (
              <th key={c} scope="col" className="px-5 py-3 font-medium first:pl-7">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-seam">
          {T.whoRows.map((r, i) => (
            <tr key={i} className="align-top">
              <th scope="row" className="py-3.5 pl-7 pr-5 font-semibold">
                {r[0]}
              </th>
              <td className="px-5 py-3.5">{r[1]}</td>
              <td className="px-5 py-3.5 text-moon/90">{r[2]}</td>
              <td className="px-5 py-3.5 text-mist/70">{r[3]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

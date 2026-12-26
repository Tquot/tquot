import type { LivePlace } from "@/lib/live/trip";

/** Restaurantes y lugares. El contacto y la nota solo se enseñan al agente. */
export function PlacesList({ title, places, forAgent = false }: { title: string; places: LivePlace[]; forAgent?: boolean }) {
  if (places.length === 0) return null;
  const several = new Set(places.map((p) => p.destination)).size > 1;

  return (
    <section className="rounded-lg border border-neutral-200 bg-white p-6">
      <h2 className="text-lg font-semibold text-neutral-900">{title}</h2>
      <p className="mt-1 text-sm text-neutral-600">Recomendaciones no incluidas en el precio</p>
      <ul className="mt-3 divide-y divide-neutral-100">
        {places.map((p) => (
          <li key={`${p.destination}${p.name}`} className="py-3 text-sm">
            <p className="font-medium text-neutral-900">{p.name}</p>
            <p className="text-neutral-600">
              {[several ? p.destination : null, p.kind, p.priceLevel, p.address].filter(Boolean).join(" · ")}
            </p>
            {forAgent ? (
              <p className="text-neutral-600">
                Nota {String(p.rating).replace(".", ",")} con {p.reviews} opiniones
                {p.phone ? ` · ${p.phone}` : ""}
                {p.website?.startsWith("http") ? (
                  <>
                    {" · "}
                    <a href={p.website} target="_blank" rel="noopener noreferrer" className="text-tquot-teal underline">
                      Web
                    </a>
                  </>
                ) : null}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

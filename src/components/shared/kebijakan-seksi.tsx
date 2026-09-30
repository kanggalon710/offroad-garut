import type { SeksiKebijakan } from "@/lib/kebijakan";

/**
 * Rangka halaman kebijakan (judul, pengantar, seksi berbutir). Dipakai
 * halaman kebijakan pembatalan dan syarat & ketentuan supaya strukturnya
 * tidak ditulis dua kali.
 */
export function KebijakanSeksi({ seksi }: { seksi: SeksiKebijakan[] }) {
  return (
    <div className="mt-8 space-y-8">
      {seksi.map((bagian) => (
        <section key={bagian.judul} aria-labelledby={`seksi-${bagian.judul}`}>
          <h2 id={`seksi-${bagian.judul}`} className="text-title font-bold">
            {bagian.judul}
          </h2>
          {bagian.pengantar ? (
            <p className="mt-2 text-muted-foreground">{bagian.pengantar}</p>
          ) : null}
          <ul className="mt-3 list-disc space-y-2 pl-5 text-muted-foreground">
            {bagian.butir.map((butir) => (
              <li key={butir} className="leading-relaxed">
                {butir}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

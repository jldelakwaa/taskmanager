import Image from "next/image";

export function BrandLogo({ alt = "Coliconstruct Engineering Services", priority = false, original = false }: { alt?: string; priority?: boolean; original?: boolean }) {
  return <span className={`company-logo${original ? " company-logo-original" : ""}`}>
    <Image src="/brand/coliconstruct-logo.png" alt={alt} width={2135} height={736} priority={priority} />
    {!original && <span className="company-logo-wordmark" aria-hidden="true" />}
  </span>;
}

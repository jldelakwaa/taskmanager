import Image from "next/image";

export function BrandLogo({ alt = "Coliconstruct Engineering Services", priority = false }: { alt?: string; priority?: boolean }) {
  return <span className="company-logo">
    <Image src="/brand/coliconstruct-logo.png" alt={alt} width={2135} height={736} priority={priority} />
    <span className="company-logo-wordmark" aria-hidden="true" />
  </span>;
}

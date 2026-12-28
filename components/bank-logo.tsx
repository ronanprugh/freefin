import Image from "next/image";

/** Stands in for the bank's name, so it carries the name as its text. */
export function BankLogo({ link, bank }: { link: string; bank: string }) {
  return (
    <Image
      // It is behind the sign-in, where the image optimizer can't go.
      unoptimized
      src={`/bank-logo/${link}`}
      alt={bank}
      title={bank}
      width={24}
      height={24}
      className="size-6 shrink-0 rounded-md bg-white object-contain"
    />
  );
}

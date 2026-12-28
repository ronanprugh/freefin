import Link from "next/link";

/** Links to newer and older pages of a list. */
export function Pages({
  page,
  pages,
  link,
}: {
  page: number;
  pages: number;
  link: (page: number) => string;
}) {
  if (pages < 2) return null;
  return (
    <nav aria-label="Pages" className="mt-6 flex items-center justify-between">
      {page > 1 ? (
        <Link className="button-quiet" href={link(page - 1)}>
          Newer
        </Link>
      ) : (
        <span />
      )}
      <span className="text-soft">
        Page {page} of {pages}
      </span>
      {page < pages ? (
        <Link className="button-quiet" href={link(page + 1)}>
          Older
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

const SIZE = 200;

/** The part of a list that a page number from the address asks for. */
export function pageOf<T>(list: T[], asked: unknown) {
  const pages = Math.max(1, Math.ceil(list.length / SIZE));
  const page = Math.min(pages, Math.max(1, Number.parseInt(`${asked}`) || 1));
  return { page, pages, items: list.slice((page - 1) * SIZE, page * SIZE) };
}

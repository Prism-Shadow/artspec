import { useRef, type ReactNode } from "react";
import { shortRfcNumber } from "artspec/browser";
import type { RfcLinkRenderer } from "./RfcIndex.js";

export interface RfcSidebarItem {
  id: string;
  number: string;
  shortTitle: string;
  href: string;
}

export interface RfcPagerLink {
  label: string;
  href: string;
}

export interface RfcSidebarProps {
  items: readonly RfcSidebarItem[];
  activeId: string;
  indexHref?: string;
  sidebarTitle?: string;
  indexLabel?: string;
  searchSlot?: ReactNode;
  onNavigate?: () => void;
  renderLink?: RfcLinkRenderer;
}

export interface RfcPagerProps {
  prev?: RfcPagerLink;
  next?: RfcPagerLink;
  prevLabel?: string;
  nextLabel?: string;
  renderLink?: RfcLinkRenderer;
}

export interface RfcShellProps {
  items: readonly RfcSidebarItem[];
  activeId: string;
  indexHref?: string;
  sidebarTitle?: string;
  indexLabel?: string;
  mobileLabel: string;
  prev?: RfcPagerLink;
  next?: RfcPagerLink;
  prevLabel?: string;
  nextLabel?: string;
  editHref?: string;
  editLabel?: string;
  searchSlot?: ReactNode;
  mobileSearchSlot?: ReactNode;
  tocSlot?: ReactNode;
  dialogSlot?: ReactNode;
  renderLink?: RfcLinkRenderer;
  children: ReactNode;
}

function defaultRenderLink({
  href,
  className,
  "aria-current": ariaCurrent,
  onClick,
  children,
}: Parameters<RfcLinkRenderer>[0]) {
  return (
    <a href={href} className={className} aria-current={ariaCurrent} onClick={onClick}>
      {children}
    </a>
  );
}

/** Left sticky RFC navigation rail with 4-digit monospace numbers and short titles. */
export function RfcSidebar({
  items,
  activeId,
  indexHref = "/rfcs",
  sidebarTitle = "RFCs",
  indexLabel = "RFC index",
  searchSlot,
  onNavigate,
  renderLink = defaultRenderLink,
}: RfcSidebarProps) {
  const isIndex = activeId === "index";
  const baseCls = "-ml-px block border-l py-1 pl-3 transition-colors";
  const activeCls =
    "border-brand-600 font-medium text-brand-700 dark:border-brand-400 dark:text-brand-400";
  const inactiveCls =
    "border-transparent text-gray-600 hover:border-gray-400 hover:text-gray-900 dark:text-gray-400 dark:hover:border-gray-600 dark:hover:text-gray-100";

  return (
    <nav aria-label={indexLabel} className="text-sm">
      {searchSlot}
      <div className="mb-6">
        <p className="mb-2 text-[13px] font-semibold text-gray-900 dark:text-gray-100">
          {sidebarTitle}
        </p>
        <ul className="space-y-0.5 border-l border-gray-200 dark:border-gray-800">
          <li>
            {renderLink({
              href: indexHref,
              onClick: onNavigate,
              "aria-current": isIndex ? "page" : undefined,
              className: `${baseCls} ${isIndex ? activeCls : inactiveCls}`,
              children: indexLabel,
            })}
          </li>
          {items.map((item) => {
            const active = !isIndex && activeId === item.id;
            return (
              <li key={item.id}>
                {renderLink({
                  href: item.href,
                  onClick: onNavigate,
                  "aria-current": active ? "page" : undefined,
                  className: `${baseCls} ${active ? activeCls : inactiveCls}`,
                  children: (
                    <span className="flex items-baseline gap-2">
                      <span className="shrink-0 font-mono text-xs text-gray-400 dark:text-gray-500">
                        {shortRfcNumber(item.number)}
                      </span>
                      <span>{item.shortTitle}</span>
                    </span>
                  ),
                })}
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}

/** Previous / Next RFC pagination footer cards. */
export function RfcPager({
  prev,
  next,
  prevLabel = "Previous",
  nextLabel = "Next",
  renderLink = defaultRenderLink,
}: RfcPagerProps) {
  if (!prev && !next) return null;
  const stepCls =
    "group flex flex-col gap-1 rounded-lg border border-gray-200 p-4 transition-colors hover:border-gray-300 dark:border-gray-800 dark:hover:border-gray-700";

  return (
    <div className="mt-10 grid gap-3 border-t border-gray-200 pt-6 sm:grid-cols-2 dark:border-gray-800">
      {prev ? (
        renderLink({
          href: prev.href,
          className: stepCls,
          children: (
            <>
              <span className="text-xs text-gray-500 dark:text-gray-400">{prevLabel}</span>
              <span className="text-sm font-medium group-hover:text-brand-700 dark:group-hover:text-brand-300">
                {prev.label}
              </span>
            </>
          ),
        })
      ) : (
        <span />
      )}
      {next
        ? renderLink({
            href: next.href,
            className: `${stepCls} sm:items-end sm:text-right`,
            children: (
              <>
                <span className="text-xs text-gray-500 dark:text-gray-400">{nextLabel}</span>
                <span className="text-sm font-medium group-hover:text-brand-700 dark:group-hover:text-brand-300">
                  {next.label}
                </span>
              </>
            ),
          })
        : null}
    </div>
  );
}

/** 3-column sticky RFC layout shell: left sidebar, center max-w-3xl article + pager, right TOC slot. */
export function RfcShell({
  items,
  activeId,
  indexHref = "/rfcs",
  sidebarTitle = "RFCs",
  indexLabel = "RFC index",
  mobileLabel,
  prev,
  next,
  prevLabel = "Previous",
  nextLabel = "Next",
  editHref,
  editLabel = "Edit this page on GitHub",
  searchSlot,
  mobileSearchSlot,
  tocSlot,
  dialogSlot,
  renderLink = defaultRenderLink,
  children,
}: RfcShellProps) {
  const mobileDetailsRef = useRef<HTMLDetailsElement>(null);
  const closeMobile = () => {
    if (mobileDetailsRef.current) mobileDetailsRef.current.open = false;
  };

  return (
    <div className="artspec-rfc-shell mx-auto w-full max-w-7xl lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="hidden border-r border-gray-200 lg:block dark:border-gray-800">
        <div className="sticky top-14 max-h-[calc(100vh-3.5rem)] overflow-y-auto px-6 py-8">
          <RfcSidebar
            items={items}
            activeId={activeId}
            indexHref={indexHref}
            sidebarTitle={sidebarTitle}
            indexLabel={indexLabel}
            searchSlot={searchSlot}
            renderLink={renderLink}
          />
        </div>
      </aside>
      <div className="min-w-0">
        <div
          className={`px-4 py-10 sm:px-6 lg:px-10 ${
            tocSlot ? "xl:grid xl:grid-cols-[minmax(0,1fr)_14rem] xl:gap-10" : ""
          }`}
        >
          <div className="min-w-0">
            <div className="mb-6 flex items-start gap-2 lg:hidden">
              <details
                ref={mobileDetailsRef}
                className="min-w-0 flex-1 rounded-lg border border-gray-200 text-sm dark:border-gray-800"
              >
                <summary className="cursor-pointer px-3 py-1.5 font-medium">
                  {sidebarTitle}: {mobileLabel}
                </summary>
                <div className="border-t border-gray-200 px-3 py-2 dark:border-gray-800">
                  <RfcSidebar
                    items={items}
                    activeId={activeId}
                    indexHref={indexHref}
                    sidebarTitle={sidebarTitle}
                    indexLabel={indexLabel}
                    onNavigate={closeMobile}
                    renderLink={renderLink}
                  />
                </div>
              </details>
              {mobileSearchSlot}
            </div>

            <article className="mx-auto w-full max-w-3xl xl:mx-0">
              {children}
              <RfcPager
                prev={prev}
                next={next}
                prevLabel={prevLabel}
                nextLabel={nextLabel}
                renderLink={renderLink}
              />
              {editHref ? (
                <p className="mt-6 flex flex-wrap gap-x-4 text-xs text-gray-400 dark:text-gray-500">
                  <a
                    href={editHref}
                    className="transition-colors hover:text-gray-700 dark:hover:text-gray-300"
                    target="_blank"
                    rel="noreferrer"
                  >
                    {editLabel}
                  </a>
                </p>
              ) : null}
            </article>
          </div>
          {tocSlot}
        </div>
      </div>
      {dialogSlot}
    </div>
  );
}

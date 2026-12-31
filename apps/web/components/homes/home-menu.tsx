"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { buyersHref, homeHref } from "../../lib/property-steps";
import { Icon } from "../icon";
import { Popover } from "../ui/popover";
import { TestApproval } from "./ownership";
import type { HomeTarget } from "./part";
import { useUnsaved } from "./unsaved";
import { useArchive } from "./use-archive";

/** Everything else one can do with a home. On its own page the first two stand beside the menu already. */
export function HomeMenu({ findBuyers = false, name, onPage = false, target, test = false }: {
  /** The button beside the menu leads to an agreement instead. */
  findBuyers?: boolean;
  name: string;
  onPage?: boolean;
  target: HomeTarget;
  test?: boolean;
}) {
  const router = useRouter();
  const { homeId } = target;
  const { leave } = useUnsaved();
  const { archive, busy, dialog } = useArchive({ homeId, name, onDone: onPage ? () => router.push("/seller/properties") : undefined });
  return (
    <>
      <Popover align="end" label={name} role="menu" trigger={(props) => <button {...props} aria-label={`More for ${name}`} className={`icon-button${onPage ? "" : " sm"}`} data-busy={busy ? "" : undefined}><Icon name="more" size={22} /></button>}>
        {(close) => (
          <>
            {onPage ? null : (
              <>
                <Link className="menu-item" href={homeHref(homeId)} role="menuitem"><Icon name="pencil" size={20} />Edit</Link>
                <Link className="menu-item" href={`/seller/properties/${homeId}`} role="menuitem"><Icon name="eye" size={20} />Preview as a buyer</Link>
                {test ? <TestApproval className="menu-item" icon target={target} /> : null}
              </>
            )}
            {findBuyers ? <Link className="menu-item" href={buyersHref(homeId)} role="menuitem"><Icon name="search" size={20} />Find other buyers</Link> : null}
            <button className="menu-item" onClick={() => { close(); leave(archive); }} role="menuitem" type="button"><Icon name="archive" size={20} />Archive</button>
          </>
        )}
      </Popover>
      {dialog}
    </>
  );
}

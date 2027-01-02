export type AppRole = "BUYER" | "SELLER" | "ADMIN";
/** What an account is for: one of the two, or both. */
export type Side = Exclude<AppRole, "ADMIN">;
export type SellerStatus = "APPROVED" | "PENDING" | "REJECTED" | "SUSPENDED";

export type SessionUser = {
  /** They agreed to older terms than today's, or nobody knows to which. */
  hasOldTerms?: true;
  /** An admin whose login still lacks the code from their phone, or who has to set that up. Until then `roles` leaves ADMIN out. */
  adminStep?: "ENTER" | "SET_UP";
  avatarVariant: string | null;
  /** Their own buyer profile, once they have started one. */
  buyerProfile: { hidden: boolean; id: string; status: "ACTIVE" | "DRAFT" | "PAUSED" } | null;
  email: string;
  id: string;
  name: string | null;
  roles: AppRole[];
  /** Null for people who do not sell. */
  sellerStatus: SellerStatus | null;
};

export function hasRole(user: Pick<SessionUser, "roles">, role: AppRole) {
  return user.roles.includes(role);
}

/** The side that an account can still get. Null for one that has both, and for one that has neither: that one is asked first. */
export function missingSide(user: Pick<SessionUser, "roles">): Side | null {
  const [buys, sells] = [hasRole(user, "BUYER"), hasRole(user, "SELLER")];
  return buys === sells ? null : buys ? "SELLER" : "BUYER";
}

export function isApprovedSeller(user: Pick<SessionUser, "roles" | "sellerStatus">) {
  return hasRole(user, "SELLER") && user.sellerStatus === "APPROVED";
}

/**
 * Who may compare buyers with their own homes. Before the account is approved it is the safe preview, by the same rounded
 * figures; an account on hold hears nothing.
 */
export function comparesHomes(user: Pick<SessionUser, "roles" | "sellerStatus">) {
  return seesBuyers(user) || (hasRole(user, "SELLER") && user.sellerStatus !== "SUSPENDED");
}

/** Approved sellers and admins see whole buyer profiles; everybody else sees the safe preview. */
export function seesBuyers(user: Pick<SessionUser, "roles" | "sellerStatus">) {
  return hasRole(user, "ADMIN") || isApprovedSeller(user);
}

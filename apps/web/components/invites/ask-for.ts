import type { Opening } from "@liber/validators";

/** What the box for the seller's own words asks for. Whoever offers a tour can say when, so the buyer doesn't have to guess times. */
export const askFor = (opening: Opening, name: string) => (opening === "SELLER_PRIVATE_VIEWING"
  ? {
    hint: `Say when you could show it, so ${name} can ask for a time that suits you. Keep it about the home.`,
    placeholder: "When could you show it? For example: Saturday morning, or any evening after 5 (optional)",
  }
  : { hint: "Keep it about the home.", placeholder: "Add something about your home (optional)" });

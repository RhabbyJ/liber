import { prisma } from "@liber/db";
import { tourParams } from "@liber/validators";
import { placeText } from "../../../../../../../lib/home-text";
import { notFound } from "../../../../../../../server/core/errors";
import { route } from "../../../../../../../server/core/route";
import { myChat } from "../../../../../../../server/messaging/chats";
import { READ } from "../../../../../../../server/messaging/limits";
import { calendarFile } from "../../../../../../../server/tours/calendar";

/** An agreed tour as a file for the person's own calendar. It holds the address, so only the two people get it. */
export const GET = route({ limit: READ, name: "GET /api/conversations/[conversationId]/tours/[tourId]/calendar", params: tourParams }, async ({ params: { conversationId, tourId }, user }) => {
  const { chat: { home, person } } = await myChat(user.id, conversationId);
  const tour = await prisma.tour.findFirst({ select: { decidedAt: true, durationMinutes: true, startsAt: true }, where: { conversationId, id: tourId, status: "CONFIRMED" } });
  if (!tour) throw notFound("This tour is no longer planned.");
  const file = calendarFile({
    agreedAt: tour.decidedAt!, conversationId, minutes: tour.durationMinutes, place: [home.address, placeText(home)].filter(Boolean).join(", "),
    startsAt: tour.startsAt!, title: home.name, with: person.name,
  });
  return new Response(file, {
    headers: { "Cache-Control": "private, no-store", "Content-Disposition": "attachment; filename=\"tour.ics\"", "Content-Type": "text/calendar; charset=utf-8" },
  });
});

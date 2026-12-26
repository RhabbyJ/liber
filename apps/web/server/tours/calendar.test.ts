import { describe, expect, it } from "vitest";
import { calendarFile } from "./calendar";

const tour = {
  agreedAt: new Date("2026-12-24T20:00:00Z"), conversationId: "85b8d464-96cd-488c-ae41-cff6bb5d057f", minutes: 90,
  place: "10 Team Grove, Unit 4, Torrance, CA 90501", startsAt: new Date("2026-12-26T22:30:00Z"), title: "10 Team Grove", with: "Dean D.",
};

describe("calendar file", () => {
  it("holds the time, the place and the length", () => {
    const file = calendarFile(tour);
    expect(file).toContain("DTSTART:20261226T223000Z\r\nDTEND:20261227T000000Z\r\n");
    expect(file).toContain("LOCATION:10 Team Grove\\, Unit 4\\, Torrance\\, CA 90501\r\n");
    expect(file.startsWith("BEGIN:VCALENDAR\r\n") && file.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });

  it("reminds an hour before", () => {
    expect(calendarFile(tour)).toContain("BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Home tour: 10 Team Grove\r\nTRIGGER:-PT1H\r\nEND:VALARM\r\nEND:VEVENT\r\n");
  });

  it("moves the entry when the time changes", () => {
    const [first, second] = [calendarFile(tour), calendarFile({ ...tour, agreedAt: new Date("2026-12-25T20:00:00Z"), startsAt: new Date("2026-12-28T22:30:00Z") })];
    const [uid, sequence] = [/^UID:.+$/m, /^SEQUENCE:(\d+)/m];
    expect(first.match(uid)![0]).toBe(second.match(uid)![0]);
    expect(Number(second.match(sequence)![1])).toBeGreaterThan(Number(first.match(sequence)![1]));
  });

  it("keeps an address from adding fields of its own", () => {
    const file = calendarFile({ ...tour, place: "10 Grove; rear\r\nEND:VEVENT\nATTACH:https://example.com \\o/" });
    expect(file.match(/^END:VEVENT/gm)).toHaveLength(1);
    expect(file).not.toMatch(/^ATTACH/m);
    expect(file.replace(/\r\n /g, "")).toContain("LOCATION:10 Grove\\; rear\\nEND:VEVENT\\nATTACH:https://example.com \\\\o/");
  });

  it("folds long lines without cutting a character", () => {
    const place = "Calle Señal 🏡 ".repeat(20).trim();
    const lines = calendarFile({ ...tour, place }).split("\r\n");
    expect(Math.max(...lines.map((line) => Buffer.byteLength(line)))).toBeLessThanOrEqual(75);
    expect(lines.join("\r\n").replace(/\r\n /g, "")).toContain(place);
  });
});

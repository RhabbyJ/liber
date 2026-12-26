import { describe, expect, it } from "vitest";
import { COUNTY_BOX, isAboutTheCounty, showsCounty } from "./map-county";
import { boxOf, fit, project, unproject, zoomAround, type Camera } from "./map-projection";

const size = { height: 800, width: 600 };
const camera: Camera = { center: [-118.14, 34.15], zoom: 11.3 };
const near = (one: readonly number[], other: readonly number[], digits = 6) => one.forEach((value, index) => expect(value).toBeCloseTo(other[index]!, digits));

describe("the map's projection", () => {
  it("goes from a place to its pixel and back", () => {
    near(project(camera, size, camera.center), [300, 400]);
    const [left, top] = project(camera, size, [-118.2, 34.2]);
    expect(left).toBeLessThan(300);
    expect(top).toBeLessThan(400);
    near(unproject(camera, size, [left, top]), [-118.2, 34.2]);
  });

  it("agrees with Mapbox about how large a kilometre is", () => {
    // 512 pixels around the equator at zoom 0: 78,271.5 metres a pixel there, and less by the cosine of the latitude.
    const metres = (78_271.516_96 * Math.cos((34.15 * Math.PI) / 180)) / 2 ** 11.3;
    const [left] = project(camera, size, [-118.14 + 0.1, 34.15]);
    expect((left - 300) * metres).toBeCloseTo((0.1 / 360) * 40_075_016.68 * Math.cos((34.15 * Math.PI) / 180), 0);
  });

  it("shows a whole box, as close as it can and with the room asked for", () => {
    const whole = boxOf(fit(COUNTY_BOX, size, { maxZoom: 12 }), size);
    expect(showsCounty(whole)).toBe(true);
    const look = fit(COUNTY_BOX, size, { margin: { bottom: 100, left: 20, right: 40, top: 60 }, maxZoom: 12 });
    const [[left, top], [right, bottom]] = [project(look, size, [COUNTY_BOX[0], COUNTY_BOX[3]]), project(look, size, [COUNTY_BOX[2], COUNTY_BOX[1]])];
    near([left, right], [20, 560]);
    expect((top + bottom) / 2).toBeCloseTo((60 + 700) / 2, 6);
    // A map lower than the free edges still shows something.
    expect(fit(COUNTY_BOX, { height: 100, width: 600 }, { margin: { bottom: 100, left: 20, right: 40, top: 60 }, maxZoom: 12 }).zoom)
      .toBeCloseTo(fit(COUNTY_BOX, { height: 50, width: 600 }, { maxZoom: 12 }).zoom, 6);
    expect(fit([-118.141, 34.149, -118.139, 34.151], size, { maxZoom: 14 }).zoom).toBe(14);
    expect(showsCounty([-118.3, 34, -118, 34.3])).toBe(false);
  });

  it("knows the whole county from a piece of it and from half of California", () => {
    const whole = fit(COUNTY_BOX, size, { margin: { bottom: 28, left: 8, right: 8, top: 8 }, maxZoom: 12 });
    const seen = (further: number) => isAboutTheCounty(boxOf({ ...whole, zoom: whole.zoom - further }, size), boxOf(whole, size));
    expect([-1, 0, 0.5, 1.5].map(seen)).toEqual([false, true, true, false]);
  });

  it("does not take a very low map for a piece of the county until it is moved", () => {
    const low = { height: 96, width: 568 };
    const best = { ...fit(COUNTY_BOX, low, { maxZoom: 12 }), zoom: 6 };
    const [lng, lat] = best.center;
    const seen = (now: Camera) => isAboutTheCounty(boxOf(now, low), boxOf(best, low));
    expect(showsCounty(boxOf(best, low))).toBe(false);
    expect([seen(best), seen({ ...best, zoom: 7 }), seen({ ...best, center: [lng, lat + 0.2] })]).toEqual([true, false, false]);
  });

  it("keeps the place under the pointer while zooming", () => {
    const under = unproject(camera, size, [120, 700]);
    near(unproject(zoomAround(camera, size, 13.1, [120, 700]), size, [120, 700]), under);
  });
});

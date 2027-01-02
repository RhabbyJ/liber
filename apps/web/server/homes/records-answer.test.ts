import { describe, expect, it } from "vitest";
import { isNamed, isOwnerOnRecord, recordOf, refusedWith } from "./records-answer";

const PropertyAddress = { Address: "1248 Grove Ave", City: "Pasadena", State: "CA", Zip: "91104-2210" };
const place = { street: "1248 Grove Ave", zip: "91104" };
const answer = (home: object, results = "YS02,YS04") => ({
  Records: [{ PropertyAddress, Parcel: { FIPSCode: "06037", UnformattedAPN: "5734012008" }, Results: results, ...home }], TotalRecords: 1, TransmissionResults: "", Version: "4.0",
});

describe("what public records say", () => {
  it("is read from text, with half baths as halves", () => {
    expect(recordOf(answer({
      IntRoomInfo: { BathCount: "3", BathPartialCount: "1", BedroomsCount: "4", StoriesCount: "2" }, Parking: { ParkingSpaceCount: "2" },
      PrimaryOwner: { Name1Full: "RIVERA  MAYA E", Name2Full: "RIVERA JOSE" }, PropertySize: { AreaBuilding: "2140", AreaLotAcres: "0.1653", AreaLotSF: "7200" }, PropertyUseInfo: { YearBuilt: "1954" },
    }), "HOME")).toEqual({
      facts: { bathrooms: 2.5, bedrooms: 4, lotSize: 7_200, parkingSpaces: 2, squareFeet: 2_140, stories: 2, yearBuilt: 1954 }, id: "06037-5734012008", owner: "RIVERA MAYA E & RIVERA JOSE", place,
    });
    expect(recordOf(answer({ PropertySize: { AreaLotAcres: "0.25", AreaLotSF: "" } }), "HOME")?.facts).toEqual({ lotSize: 10_890 });
  });

  it("is left out where it says nothing: zeros, blanks, codes, impossible numbers", () => {
    expect(recordOf(answer({
      IntRoomInfo: { BathCount: "0", BedroomsCount: "", StoriesCount: "2+B" }, Parking: {}, PrimaryOwner: { Name1Full: " " }, PropertySize: { AreaBuilding: "1.85", AreaLotSF: "0" }, PropertyUseInfo: { YearBuilt: "9999" },
    }), "HOME")).toEqual({ facts: {}, id: "06037-5734012008", owner: null, place });
    expect(recordOf(answer({ PropertyAddress: { Address: "1248 Grove Ave", Zip: "" } }), "HOME")?.place).toBeNull();
  });

  it("is only what this type of home has", () => {
    const home = answer({ IntRoomInfo: { BathCount: "2", BedroomsCount: "3" }, PropertySize: { AreaBuilding: "1200", AreaLotSF: "90000" }, PropertyUseInfo: { YearBuilt: "1990" } });
    expect(recordOf(home, "CONDO")?.facts).toEqual({ bathrooms: 2, bedrooms: 3, squareFeet: 1_200, yearBuilt: 1990 });
    expect(recordOf(home, "LAND")?.facts).toEqual({ lotSize: 90_000 });
  });

  it("is nothing for an address they do not know, know twice, or an answer without a home", () => {
    for (const body of [null, "<html>", {}, { Records: [] }, { Records: "none" }, answer({}, "YE01"), answer({}, "YS02,YS05"), answer({ Parcel: {} })]) expect(recordOf(body, "HOME")).toBeNull();
  });

  it("says when the question itself was refused", () => {
    expect(refusedWith({ TotalRecords: 0, TransmissionResults: "GE05" })).toBe("GE05");
    expect(refusedWith(answer({}))).toBeNull();
    expect(refusedWith(null)).toBeNull();
  });
});

it("finds an account's name in the county's words, whatever the order", () => {
  for (const [owner, name] of [["RIVERA MAYA E", "Maya Rivera"], ["RIVERA MAYA & JOSE", "José Rivera"], ["O'NEIL-SMITH ANN", "Ann O'Neil-Smith"], ["THE MAYA RIVERA LIVING TRUST", "Maya Rivera"], ["MADONNA", "Madonna"], ["MAYA O", "Maya O."]] as const) expect(isNamed(owner, name), name).toBe(true);
  for (const [owner, name] of [["RIVERA JOSE", "Maya Rivera"], ["GROVE HOLDINGS LLC", "Maya Rivera"], ["RIVERA MAYA", "Rivera"], ["RIVERA MAYA", ""], ["", ""], ["MAYA ORTEGA", "Maya O"]] as const) expect(isNamed(owner, name), owner).toBe(false);
});

it("takes only the person on the ID for the owner on record, never somebody with half the name, a family or a company", () => {
  for (const [owner, name] of [
    ["RIVERA MAYA", "MAYA RIVERA"], ["RIVERA MAYA E", "MAYA ELENA RIVERA"], ["RIVERA MAYA", "MAYA ELENA RIVERA"], ["RIVERA JOSE & MAYA", "MAYA RIVERA"], ["Maya Rivera; Theo Marsh", "MAYA RIVERA"], ["O'NEIL ANN", "ANN O'NEIL"], ["RIVERA MAYA LIVING TRUST", "MAYA RIVERA"], ["SMITH JOHN JR", "JOHN SMITH JR"],
  ] as const) expect(isOwnerOnRecord(owner, name), `${owner} / ${name}`).toBe(true);
  for (const [owner, name] of [
    ["GARCIA JOSE M", "JOSE LUIS GARCIA"], ["RIVERA JOSE", "MAYA RIVERA"], ["RIVERA FAMILY TRUST", "MAYA RIVERA"], ["RIVERA HOLDINGS LLC", "MAYA RIVERA"], ["MARSH MAYA & RIVERA THEO", "MAYA RIVERA"], ["", "MAYA RIVERA"], ["RIVERA MAYA", "MAYA"],
    ["SMITH JOHN SR", "JOHN SMITH JR"], ["SMITH JOHN", "JOHN SMITH JR"], ["SMITH JOHN SR", "JOHN SMITH"], ["SMITH JOHN III & ANN", "JOHN SMITH"],
    ["RIVERA MAYA L L C", "MAYA RIVERA"], ["MAYA RIVERA, L.L.C.", "MAYA RIVERA"], ["RIVERA MAYA ESTATE OF", "MAYA RIVERA"], ["RIVERA MAYA (DEC'D)", "MAYA RIVERA"], ["MAYA RIVERA ENTERPRISES", "MAYA RIVERA"], ["MAYA RIVERA SERVICES", "MAYA RIVERA"],
  ] as const) expect(isOwnerOnRecord(owner, name), `${owner} / ${name}`).toBe(false);
});

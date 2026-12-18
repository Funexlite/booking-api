import { describe, it, expect } from "@jest/globals";
import {
    fmL,
    rPCl, 
    isValZ, 
    pCl, 
    pI, 
    pLD, 
    toLI
} from "../src/time.js";

describe("pI", () => {
    it("reads an offset and returns the same moment in UTC", () => {
        expect(pI("2027-03-14T09:00:00-04:00").toISOString()).toBe("2027-03-14T13:00:00.000Z");
        expect(pI("2027-03-14T13:00:00Z").toISOString()).toBe("2027-03-14T13:00:00.000Z");
        expect(pI("2027-03-14T14:00:00+01:00").toISOString()).toBe("2027-03-14T13:00:00.000Z");
    });

    it.each(["2027-03-14T09:00:00", "2027-03-14", "tomorrow", "", 5, null])("refuses %p", (value) => {
        expect(pI(value)).toBeNull();
    });

    it("refuses an impossible date", () => {
        expect(pI("2027-02-31T09:00:00Z")).toBeNull();
    });
});

describe("zones and local dates", () => {
    it("validates IANA zone names", () => {
        expect(isValZ("Africa/Lagos")).toBe(true);
        expect(isValZ("America/New_York")).toBe(true);
        expect(isValZ("Mars/Olympus")).toBe(false);
        expect(isValZ("")).toBe(false);
    });

    it("reads a local date and refuses a fake one", () => {
        expect(pLD("2027-03-14", "America/New_York").toISODate()).toBe("2027-03-14");
        expect(pLD("2027-02-31", "UTC")).toBeNull();
        expect(pLD("14/03/2027", "UTC")).toBeNull();
    });

    it("writes the same instant as local time with the right offset", () => {
        const instant = new Date("2027-03-14T13:00:00Z");
        expect(toLI(instant, "America/New_York")).toBe("2027-03-14T09:00:00-04:00");
        expect(toLI(instant, "Africa/Lagos")).toBe("2027-03-14T14:00:00+01:00");
        expect(toLI(new Date("2027-03-13T14:00:00Z"), "America/New_York")).toBe("2027-03-13T09:00:00-05:00");
    });

    it("words a time for people, with the zone's abbreviation", () => {
        expect(fmL(new Date("2027-03-02T14:00:00Z"), "America/New_York")).toContain("09:00");
        expect(fmL(new Date("2027-03-02T14:00:00Z"), "Africa/Lagos")).toContain("15:00");
    });
});

describe("clock strings", () => {
    it("converts HH:MM to minutes and back", () => {
        expect(pCl("09:30")).toBe(570);
        expect(pCl("24:00")).toBe(1440);
        expect(pCl("25:00")).toBeNull();
        expect(pCl("9:30")).toBeNull();
        expect([rPCl(570), rPCl(0), rPCl(1440)]).toEqual(["09:30", "00:00", "24:00"]);
    });
});
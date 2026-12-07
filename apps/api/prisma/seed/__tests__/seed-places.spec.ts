import { describe, expect, it } from "vitest";

import { placesIn } from "../seed-places";

/** Malaysian postcodes are five digits. */
const POSTCODE = /^\d{5}$/u;

describe("placesIn", () => {
	it("lists Kuala Lumpur's places at real KL postcodes (50000–60000)", () => {
		const places = placesIn("Kuala Lumpur");
		expect(places.length).toBeGreaterThan(0);
		expect(places).toContainEqual({ city: "Kuala Lumpur", postcode: "50450" });
		expect(places).toContainEqual({ city: "Setapak", postcode: "53300" });
		for (const { postcode } of places) {
			expect(postcode).toMatch(POSTCODE);
			expect(postcode >= "50000" && postcode <= "60000").toBe(true);
		}
	});

	it("lists Melaka's towns, each at its own postcodes (75000–78309)", () => {
		const places = placesIn("Melaka");
		expect(places).toContainEqual({ city: "Jasin", postcode: "77000" });
		expect(new Set(places.map((place) => place.city)).size).toBeGreaterThan(1);
		for (const { postcode } of places) {
			expect(postcode).toMatch(POSTCODE);
			expect(postcode >= "75000" && postcode <= "78309").toBe(true);
		}
	});
});

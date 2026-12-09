import { afterEach, describe, expect, it, vi } from "vitest";
import { HOTEL_PARTNERS, hotelLink, placeQuery } from "@/features/stays/links";
import { pickAgodaResult, resolvePartnerUrl } from "@/features/stays/resolve";

describe("placeQuery", () => {
  it("joins hotel and city when distinct", () => {
    expect(placeQuery("NH Collection Berlin Mitte Friedrichstrasse", "Berlin")).toBe(
      "NH Collection Berlin Mitte Friedrichstrasse, Berlin",
    );
  });

  it("does not repeat the city when the hotel name already ends with it", () => {
    expect(placeQuery("Radisson Collection Hotel, Berlin", "Berlin")).toBe("Radisson Collection Hotel, Berlin");
    expect(placeQuery("Meliá Berlin", "Berlin")).toBe("Meliá Berlin");
  });
});

describe("hotelLink", () => {
  const stay = {
    hotel: "NH Collection Berlin Mitte Friedrichstrasse",
    city: "Berlin",
    checkIn: "2027-04-13",
    checkOut: "2027-04-17",
    guests: 1,
  };

  it("builds Booking.com search URL with stay dates and occupancy", () => {
    const u = new URL(hotelLink("BookingCom", stay)!);
    expect(u.hostname).toBe("www.booking.com");
    expect(u.searchParams.get("ss")).toBe("NH Collection Berlin Mitte Friedrichstrasse, Berlin");
    expect(u.searchParams.get("checkin")).toBe("2027-04-13");
    expect(u.searchParams.get("checkout")).toBe("2027-04-17");
    expect(u.searchParams.get("group_adults")).toBe("1");
    expect(u.searchParams.get("no_rooms")).toBe("1");
  });

  it("builds Agoda search URL with hotel, city, and checkout metadata for server resolution", () => {
    const u = new URL(hotelLink("Agoda", stay)!);
    expect(u.hostname).toBe("www.agoda.com");
    expect(u.searchParams.get("hotel")).toBe(stay.hotel);
    expect(u.searchParams.get("city")).toBe("Berlin");
    expect(u.searchParams.get("checkIn")).toBe("2027-04-13");
    expect(u.searchParams.get("checkOut")).toBe("2027-04-17");
    expect(u.searchParams.get("los")).toBe("4");
  });

  it("uses Trip.com global search instead of /hotels/list without a cityId", () => {
    const u = new URL(hotelLink("CtripTA", stay)!);
    expect(u.hostname).toBe("www.trip.com");
    expect(u.pathname).toBe("/global-gssearch/searchlist/search");
    expect(u.searchParams.get("keyword")).toBe("NH Collection Berlin Mitte Friedrichstrasse Berlin");
    expect(Object.keys(HOTEL_PARTNERS)).toEqual(["BookingCom", "Agoda", "CtripTA"]);
  });
});

describe("pickAgodaResult", () => {
  it("prefers matching IsHotel entry over IsDefault", () => {
    const url = pickAgodaResult(
      [
        { IsDefault: true, IsHotel: false, ResultUrl: "/pages/agoda/default/page_textSearchResult.aspx?asq=abc" },
        {
          IsHotel: true,
          CityId: 2366,
          Name: "NH Collection Berlin Mitte Friedrichstrasse",
          CityName: "Berlin",
          ResultUrl: "/search?hotel=51219&selectedproperty=51219&asq=xyz",
        },
      ],
      "NH Collection Berlin Mitte Friedrichstrasse",
      "Berlin",
    );
    expect(url).toBe("/search?hotel=51219&selectedproperty=51219&asq=xyz");
  });

  it("falls back to city ResultUrl when no hotel matches", () => {
    const url = pickAgodaResult(
      [
        { IsDefault: true, ResultUrl: "/search?asq=default" },
        { IsDefault: false, IsHotel: false, CityId: 2366, Name: "Berlin", ResultUrl: "/search?city=2366&asq=citytok" },
      ],
      "Unknown Boutique Stay",
      "Berlin",
    );
    expect(url).toBe("/search?city=2366&asq=citytok");
  });
});

describe("resolvePartnerUrl", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("rewrites Agoda search URLs to the resolved property URL with dates and guests", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ViewModelList: [
              { IsDefault: true, ResultUrl: "/pages/agoda/default/page_textSearchResult.aspx?asq=0" },
              {
                IsHotel: true,
                CityId: 2366,
                CityName: "Berlin",
                Name: "NH Collection Berlin Mitte Friedrichstrasse",
                ResultUrl: "/search?hotel=51219&selectedproperty=51219&asq=token123",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const input = new URL(
      "https://www.agoda.com/search?textToSearch=NH%20Collection%20Berlin%20Mitte%20Friedrichstrasse%2C%20Berlin&hotel=NH%20Collection%20Berlin%20Mitte%20Friedrichstrasse&city=Berlin&checkIn=2027-04-13&checkOut=2027-04-17&los=4&rooms=1&adults=1&children=0",
    );
    const out = await resolvePartnerUrl(input);
    expect(out.hostname).toBe("www.agoda.com");
    expect(out.pathname).toBe("/search");
    expect(out.searchParams.get("hotel")).toBe("51219");
    expect(out.searchParams.get("selectedproperty")).toBe("51219");
    expect(out.searchParams.get("asq")).toBe("token123");
    expect(out.searchParams.get("checkIn")).toBe("2027-04-13");
    expect(out.searchParams.get("checkOut")).toBe("2027-04-17");
    expect(out.searchParams.get("adults")).toBe("1");
  });

  it("strips helper params when Agoda suggest returns nothing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ ViewModelList: [] }), { status: 200 })),
    );

    const input = new URL(
      "https://www.agoda.com/search?textToSearch=GhostStay%2C%20Nowhere&hotel=GhostStay&city=Nowhere&checkIn=2027-04-13&checkOut=2027-04-17&los=4&rooms=1&adults=1&children=0",
    );
    const out = await resolvePartnerUrl(input);
    expect(out.searchParams.get("textToSearch")).toBe("GhostStay, Nowhere");
    expect(out.searchParams.has("hotel")).toBe(false);
    expect(out.searchParams.has("city")).toBe(false);
  });
});

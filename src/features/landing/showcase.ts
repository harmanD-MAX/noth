import type { LandingPick } from "./picks";

const thumb = (file: string, md5: string, w: number) => `https://upload.wikimedia.org/wikipedia/commons/thumb/${md5[0]}/${md5}/${file}/${w}px-${file}`;

/** The three hero places (Wikimedia Commons photos, all 2000 px+ originals). */
export const SHOWCASE: LandingPick[] = [
  {
    vibe: "mountains",
    name: "Banff",
    place: { id: "WDQ41858", name: "Banff", kind: "town", country: "Canada", countryCode: "CA", lat: 51.1784, lng: -115.5708 },
    photo: thumb("Moraine_Lake_17092005.jpg", "c5", 960),
    hero: thumb("Moraine_Lake_17092005.jpg", "c5", 1280),
  },
  {
    vibe: "mountains",
    name: "Pangong Lake",
    place: { id: "WDQ1032254", name: "Pangong Tso", kind: "town", country: "India", countryCode: "IN", lat: 33.7047, lng: 78.75 },
    photo: thumb("Pangong_Tso_2.jpg", "8b", 960),
    hero: thumb("Pangong_Tso_2.jpg", "8b", 1280),
  },
  {
    vibe: "mountains",
    name: "Mt Pilatus",
    place: { id: "WDQ15265", name: "Mount Pilatus", kind: "town", country: "Switzerland", countryCode: "CH", lat: 46.9739, lng: 8.2411 },
    photo: thumb("Pilatus_%28mountain%29.JPG", "50", 960),
    hero: thumb("Pilatus_%28mountain%29.JPG", "50", 1280),
  },
];

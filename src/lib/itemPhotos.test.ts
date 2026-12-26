import { describe, expect, it } from "vitest";
import { itemPhotoRoles, workPhotoCatalog } from "./itemPhotos";

const OB = "https://books.hitechfurniture.online/x.jpg";
const STAFF = "https://cdn/staff.jpg";

describe("itemPhotoRoles", () => {
  it("ready stock with only the OB photo puts it in the Image column", () => {
    expect(itemPhotoRoles({ catalog_image_url: OB })).toMatchObject({ main: OB, reference: null });
  });
  it("staff photo wins and OB photo becomes a reference", () => {
    expect(itemPhotoRoles({ item_image_url: `${STAFF}\nhttps://cdn/2.jpg`, catalog_image_url: OB })).toMatchObject({ main: STAFF, reference: OB });
  });
  it("sketch present keeps OB photo as reference only", () => {
    expect(itemPhotoRoles({ sketch_url: "s.png", catalog_image_url: OB })).toMatchObject({ main: null, reference: OB });
  });
  it("custom item never uses the OB photo as the product", () => {
    expect(itemPhotoRoles({ stock_decision: "custom", catalog_image_url: OB })).toMatchObject({ main: null, reference: OB });
    expect(itemPhotoRoles({ fulfillment_route: "custom", catalog_image_url: OB })).toMatchObject({ main: null, reference: OB });
  });
});

describe("itemPhotoRoles keeps every photo", () => {
  it("returns all staff photos (model + cloth swatches) and all catalog photos", () => {
    const r = itemPhotoRoles({
      item_image_url: `${STAFF}\nhttps://cdn/cloth1.jpg\n\nhttps://cdn/cloth2.jpg`,
      catalog_image_url: `${OB}\nhttps://books.hitechfurniture.online/y.jpg`,
    });
    expect(r.main).toBe(STAFF);
    expect(r.extras).toEqual(["https://cdn/cloth1.jpg", "https://cdn/cloth2.jpg"]);
    expect(r.references).toEqual([OB, "https://books.hitechfurniture.online/y.jpg"]);
  });
  it("ready stock with several catalog photos shows the rest as extras", () => {
    const r = itemPhotoRoles({ catalog_image_url: `${OB}\nhttps://cdn/side.jpg` });
    expect(r.main).toBe(OB);
    expect(r.extras).toEqual(["https://cdn/side.jpg"]);
    expect(r.references).toEqual([]);
  });
});

describe("workPhotoCatalog", () => {
  it("hides the catalog photo for custom items only", () => {
    expect(workPhotoCatalog({ fulfillment_route: "custom", catalog_image_url: OB })).toBeNull();
    expect(workPhotoCatalog({ catalog_image_url: OB })).toBe(OB);
  });
});

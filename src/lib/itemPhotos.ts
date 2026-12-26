// Which photo goes where on a quotation item (display only — nothing is saved).
//
//  * Staff photo (item_image_url) always wins the Image column.
//  * Ready-stock item with no staff photo and no sketch: the Output Books / catalog
//    photo IS the product, so it goes in the Image column.
//  * Otherwise the catalog photo is only a reference: shown small, labelled
//    "Reference only – not final model".
//  * Custom items (made to order): the catalog photo is never the product. It is
//    shown only on the quotation as a reference, and hidden on delivery notes,
//    worker jobs, warehouse and supplier orders (use `workPhotoCatalog`).
import { allUrls, firstUrl } from "@/lib/firstUrl";
import { isCustomItem, type PhotoGateItem } from "@/lib/orderPhotoGate";

export const REFERENCE_LABEL = "Reference only – not final model";

export type ItemPhotoRoles = {
  /** Photo for the Image column (null = show the empty box). */
  main: string | null;
  /** Catalog photo to show small with REFERENCE_LABEL (null = none). */
  reference: string | null;
  /** Every other staff photo of the item (cloth / fabric swatches etc.), after `main`. */
  extras: string[];
  /** Every catalog photo shown small with REFERENCE_LABEL (first one = `reference`). */
  references: string[];
};

export function itemPhotoRoles(it: PhotoGateItem): ItemPhotoRoles {
  const staffAll = allUrls(it.item_image_url);
  const catalogAll = allUrls(it.catalog_image_url);
  const staff = staffAll[0] ?? firstUrl(it.item_image_url);
  const catalog = catalogAll[0] ?? firstUrl(it.catalog_image_url);
  const sketch = firstUrl(it.sketch_url);
  if (staff) {
    const refs = catalogAll.filter((u) => u !== staff);
    return { main: staff, reference: refs[0] ?? null, extras: staffAll.slice(1), references: refs };
  }
  if (catalog && !sketch && !isCustomItem(it)) {
    // The first catalog photo is the product; any further catalog photos are extra views.
    return { main: catalog, reference: null, extras: catalogAll.slice(1), references: [] };
  }
  return { main: null, reference: catalog, extras: [], references: catalogAll };
}

/** Catalog photo for shop-floor documents: hidden for custom items. */
export function workPhotoCatalog(it: PhotoGateItem): string | null {
  return isCustomItem(it) ? null : firstUrl(it.catalog_image_url);
}

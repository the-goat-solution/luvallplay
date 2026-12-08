// The stock grid's columns (admin Shop). A size is DATA (shop_variants.size, "One size" for a product with
// no sizes: lib/shop-db.ts), so it is the lookup key; only the header the admin reads is translated.
export const ONE_SIZE = "One size";

export function stockSizes(hasSizes: boolean, allSizes: readonly string[]): string[] {
  return hasSizes ? [...allSizes] : [ONE_SIZE];
}

export function findVariant<V extends { fit: string; size: string }>(variants: readonly V[], fit: string, size: string): V | undefined {
  return variants.find((v) => v.fit === fit && v.size === size);
}

/** The words shown for a size: the stored size itself, except the no-sizes marker. */
export function sizeLabel(size: string, oneSize: string): string {
  return size === ONE_SIZE ? oneSize : size;
}

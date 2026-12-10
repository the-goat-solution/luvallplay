import type { Metadata } from "next";
import { Navigation } from "@/components/Navigation";
import { Footer } from "@/components/Footer";
import { Lightbox } from "@/components/Lightbox";
import { GalleryGrid } from "@/components/gallery/GalleryGrid";
import { fetchGallery } from "@/lib/sanity-queries";
import { buildGalleryPool } from "@/lib/gallery-pool";
import { clubBrand } from "@/lib/club";
import { clubPageMeta, clubPhotos } from "@/context/club-site";

export async function generateMetadata(): Promise<Metadata> {
  return clubPageMeta(await clubBrand()).gallery;
}

export const revalidate = 60;

const PER_PAGE = 24;

export default async function GalleryPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { page: rawPage } = await searchParams;
  // Three Wolves' bundled photos stay on its own site.
  const pool = clubPhotos(await buildGalleryPool(await fetchGallery()), await clubBrand());
  const pages = Math.max(1, Math.ceil(pool.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Number(rawPage) || 1));
  const items = pool.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  return (
    <>
      <Navigation />
      <GalleryGrid items={items} page={page} pages={pages} total={pool.length} />
      <Footer />
      <Lightbox images={items} />
    </>
  );
}

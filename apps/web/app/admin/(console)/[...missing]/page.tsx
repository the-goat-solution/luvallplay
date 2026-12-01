import { notFound } from "next/navigation";

// Any address under /admin that no page answers: the admin's own 404
// (../not-found.tsx), inside the frame, instead of the site-wide one.
export default function AdminMissing(): never {
  notFound();
}

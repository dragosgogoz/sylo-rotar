import { markImage } from "@/components/brand/mark";

// The icon an iPhone uses for "Add to Home Screen". iOS rounds the corners itself, so the square is full.
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return markImage(180, true);
}

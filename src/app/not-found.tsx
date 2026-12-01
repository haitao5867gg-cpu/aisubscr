import { NotFoundCard } from "@/components/NotFoundCard";
import "./(shop)/storefront.css";

export default function NotFound() {
  return (
    <main className="storefront">
      <div className="container store-fallback"><NotFoundCard /></div>
    </main>
  );
}

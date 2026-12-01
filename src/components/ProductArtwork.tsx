export function ProductArtwork({
  imageUrl,
  isSubscription,
}: {
  imageUrl?: string | null;
  isSubscription: boolean;
}) {
  return (
    <div className="product-artwork" data-product-kind={isSubscription ? "subscription" : "one-time"}>
      {imageUrl ? (
        // Product images use the store's existing upload origin.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt="" width={480} height={240} loading="lazy" />
      ) : (
        <span className="product-shape" aria-hidden="true" />
      )}
    </div>
  );
}

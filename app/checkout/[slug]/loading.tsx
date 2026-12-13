// Suspense boundary: the checkout page reads request-time params (cacheComponents).
export default function CheckoutLoading() {
  return (
    <div className="pt-24 pb-20 bg-cyber-dark min-h-screen">
      <div className="section-container max-w-5xl animate-pulse grid lg:grid-cols-5 gap-8">
        <div className="lg:col-span-3 h-96 rounded-2xl bg-cyber-card" />
        <div className="lg:col-span-2 h-72 rounded-2xl bg-cyber-card" />
      </div>
    </div>
  );
}

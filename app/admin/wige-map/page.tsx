'use client';

import dynamic from 'next/dynamic';

const WigeMapClient = dynamic(() => import('./wige-map-client'), { ssr: false });

export default function WigeMapPage() {
  return <WigeMapClient />;
}

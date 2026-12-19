'use client';

import React from 'react';
import { DeductionsManager } from '@/components/payroll/DeductionsManager';

export default function DeductionsPage() {
  return (
    <div className="p-4 max-w-7xl mx-auto">
      <DeductionsManager />
    </div>
  );
}

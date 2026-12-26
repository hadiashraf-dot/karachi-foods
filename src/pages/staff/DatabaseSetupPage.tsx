import React from 'react';
import { StaffLayout } from '../../components/staff/StaffLayout';
import { DatabaseSetupGuide } from '../../components/setup/DatabaseSetupGuide';

export function DatabaseSetupPage() {
  return (
    <StaffLayout
      title="Database Setup"
      subtitle="Connection diagnostics, environment status, and beginner-friendly Supabase guide"
    >
      <DatabaseSetupGuide />
    </StaffLayout>
  );
}

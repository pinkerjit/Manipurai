/**
 * SAYOL AI – Community Contributor & Rewards Dashboard Entrypoint
 */

import React from 'react';
import { User } from '../types';
import { ContributorRewardsPortal } from './rewards/ContributorRewardsPortal';

interface ContributorDashboardProps {
  currentUser: User;
  onOpenKeyboard: () => void;
  defaultSubTab?: string;
}

export const ContributorDashboard: React.FC<ContributorDashboardProps> = ({
  onOpenKeyboard,
  defaultSubTab = 'dashboard',
}) => {
  return (
    <ContributorRewardsPortal
      onOpenKeyboard={onOpenKeyboard}
      defaultSubTab={defaultSubTab}
    />
  );
};

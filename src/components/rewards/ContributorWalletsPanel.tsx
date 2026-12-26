import React, { useState } from 'react';
import { Wallet, IndianRupee, ArrowRightLeft, ShieldCheck, Clock, CheckCircle2, AlertCircle } from 'lucide-react';
import {
  type CashTxRecord,
  type CashWallet,
  type GlobalRewardsConfig,
  type PayoutRecord,
  type PointsTxRecord,
  type PointsWallet,
  type WithdrawalRecord,
  formatInr,
} from './RewardsTypes';
import { p5Fetch } from '../phase5/phase5Api';

interface Props {
  view: 'points_wallet' | 'cash_rewards' | 'withdraw_money' | 'payout_history';
  authenticated: boolean;
  onRequireSignIn: () => void;
  pointsWallet: PointsWallet;
  cashWallet: CashWallet;
  globalConfig: GlobalRewardsConfig;
  budgetAvailableInr: number;
  pointsTransactions: PointsTxRecord[];
  cashTransactions: CashTxRecord[];
  withdrawals: WithdrawalRecord[];
  payouts: PayoutRecord[];
  onRefresh: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const ContributorWalletsPanel: React.FC<Props> = ({
  view,
  authenticated,
  onRequireSignIn,
  pointsWallet,
  cashWallet,
  globalConfig,
  budgetAvailableInr,
  pointsTransactions,
  cashTransactions,
  withdrawals,
  payouts,
  onRefresh,
  onNotify,
}) => {
  const [pointsToConvert, setPointsToConvert] = useState(String(globalConfig.minRedemptionPoints));
  const [converting, setConverting] = useState(false);

  const [upiId, setUpiId] = useState('');
  const [accountHolderName, setAccountHolderName] = useState(cashWallet.accountHolderName || '');
  const [savingUpi, setSavingUpi] = useState(false);

  const [withdrawAmount, setWithdrawAmount] = useState(String(globalConfig.minWithdrawalInr));
  const [requestingWithdraw, setRequestingWithdraw] = useState(false);

  const handleConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authenticated) return onRequireSignIn();
    try {
      setConverting(true);
      const res = await p5Fetch('/api/rewards/wallet/convert', {
        method: 'POST',
        body: JSON.stringify({ pointsToConvert: Number(pointsToConvert) }),
      });
      const data = await res.json();
      if (!res.ok) return onNotify(data.error || 'Conversion failed.', true);
      onNotify(`Converted ${pointsToConvert} approved points into ${formatInr(data.cashAmountInr)}.`);
      onRefresh();
    } catch {
      onNotify('Conversion failed.', true);
    } finally {
      setConverting(false);
    }
  };

  const handleSaveUpi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authenticated) return onRequireSignIn();
    try {
      setSavingUpi(true);
      const res = await p5Fetch('/api/rewards/wallet/upi', {
        method: 'PUT',
        body: JSON.stringify({ upiId, accountHolderName }),
      });
      const data = await res.json();
      if (!res.ok) return onNotify(data.error || 'Could not save UPI details.', true);
      setUpiId('');
      onNotify(`UPI payout destination saved securely (${data.upiIdMasked}).`);
      onRefresh();
    } catch {
      onNotify('Failed to update UPI credentials.', true);
    } finally {
      setSavingUpi(false);
    }
  };

  const handleRequestWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authenticated) return onRequireSignIn();
    try {
      setRequestingWithdraw(true);
      const res = await p5Fetch('/api/rewards/withdrawals', {
        method: 'POST',
        body: JSON.stringify({ amountInr: Number(withdrawAmount) }),
      });
      const data = await res.json();
      if (!res.ok) return onNotify(data.error || 'Withdrawal request failed.', true);
      onNotify(`Withdrawal ${data.withdrawal.requestCode} submitted for administrator UPI verification.`);
      onRefresh();
    } catch {
      onNotify('Failed to submit withdrawal request.', true);
    } finally {
      setRequestingWithdraw(false);
    }
  };

  if (view === 'points_wallet') {
    const previewInr = Number(pointsToConvert || 0) * globalConfig.pointToInrRate;
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5">
            <div className="text-xs text-[#5E7B96]">Approved Points (Redeemable)</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#142333] dark:text-white">
              {pointsWallet.approvedPoints}
            </div>
            <div className="text-[11px] text-emerald-600 mt-1">Ready for cash conversion</div>
          </div>
          <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5">
            <div className="text-xs text-[#5E7B96]">Pending Review Points</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-amber-600">
              {pointsWallet.pendingPoints}
            </div>
            <div className="text-[11px] text-[#5E7B96] mt-1">Not redeemable until admin approval</div>
          </div>
          <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5">
            <div className="text-xs text-[#5E7B96]">Total Lifetime Earned</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#1A73C7] dark:text-[#7ED0FF]">
              {pointsWallet.totalEarnedPoints}
            </div>
            <div className="text-[11px] text-[#5E7B96] mt-1">Credited upon admin verification</div>
          </div>
          <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5">
            <div className="text-xs text-[#5E7B96]">Redeemed / Reversed</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#142333] dark:text-white">
              {pointsWallet.redeemedPoints} / {pointsWallet.reversedPoints}
            </div>
            <div className="text-[11px] text-[#5E7B96] mt-1">Immutable ledger audited</div>
          </div>
        </div>

        {/* Convert Approved Points to Cash */}
        <form
          onSubmit={handleConvert}
          className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#142333] dark:text-white flex items-center gap-2">
                <ArrowRightLeft size={16} className="text-[#32A0F2]" />
                Convert Approved Points to Cash Wallet
              </h3>
              <p className="text-xs text-[#5E7B96] dark:text-[#9CB7D1]">
                Current rate: 1 point = {formatInr(globalConfig.pointToInrRate)} (100 pts = {formatInr(100 * globalConfig.pointToInrRate)}). Minimum redemption: {globalConfig.minRedemptionPoints} approved points. Pending points are strictly excluded.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="number"
              min={globalConfig.minRedemptionPoints}
              step={1}
              value={pointsToConvert}
              onChange={e => setPointsToConvert(e.target.value)}
              className="w-44 px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] text-xs font-mono tabular-nums"
            />
            <span className="text-xs font-mono tabular-nums text-[#1A73C7] dark:text-[#7ED0FF]">
              = {formatInr(Number.isFinite(previewInr) ? previewInr : 0)} redeemable cash
            </span>
            <button
              type="submit"
              disabled={converting || pointsWallet.approvedPoints < globalConfig.minRedemptionPoints}
              className="px-4 py-2.5 rounded-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white text-xs font-semibold shadow-xs disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {converting ? 'Converting...' : 'Convert Approved Points'}
            </button>
          </div>
        </form>

        {/* Points Ledger */}
        <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E6F3FC] dark:border-[#213652] text-xs font-bold text-[#142333] dark:text-white">
            Immutable Points Ledger
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-[#E6F3FC] dark:border-[#213652] text-[#5E7B96]">
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Reason</th>
                  <th className="py-2.5 px-4 text-right">Points</th>
                  <th className="py-2.5 px-4 text-right">Approved Bal</th>
                  <th className="py-2.5 px-4 text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF7FD] dark:divide-[#1E314A]">
                {pointsTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-[#5E7B96]">
                      No points transactions recorded yet. Submit your first Manipuri word, sentence, or recording.
                    </td>
                  </tr>
                ) : (
                  pointsTransactions.map(tx => (
                    <tr key={tx.id}>
                      <td className="py-2.5 px-4 capitalize font-medium">{tx.txType.replace(/_/g, ' ')}</td>
                      <td className="py-2.5 px-4 text-[#4D657C] dark:text-[#9CB7D1]">{tx.reason}</td>
                      <td className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold ${tx.pointsDelta >= 0 ? 'text-emerald-600' : 'text-amber-600'}`}>
                        {tx.pointsDelta >= 0 ? `+${tx.pointsDelta}` : tx.pointsDelta}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{tx.balanceAfterApproved}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#5E7B96]">
                        {new Date(tx.createdAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (view === 'cash_rewards') {
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5">
            <div className="text-xs text-[#5E7B96]">Available Redeemable Cash</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-emerald-600">
              {formatInr(cashWallet.availableBalanceInr)}
            </div>
            <div className="text-[11px] text-[#5E7B96] mt-1">Eligible for UPI withdrawal</div>
          </div>
          <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5">
            <div className="text-xs text-[#5E7B96]">Locked in Pending Withdrawal</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-amber-600">
              {formatInr(cashWallet.lockedWithdrawalInr)}
            </div>
            <div className="text-[11px] text-[#5E7B96] mt-1">Awaiting administrator payout verification</div>
          </div>
          <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5">
            <div className="text-xs text-[#5E7B96]">Total Cash Paid Out</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#1A73C7] dark:text-[#7ED0FF]">
              {formatInr(cashWallet.totalPaidInr)}
            </div>
            <div className="text-[11px] text-[#5E7B96] mt-1">Completed UPI payouts</div>
          </div>
        </div>

        <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E6F3FC] dark:border-[#213652] text-xs font-bold text-[#142333] dark:text-white">
            Cash Reward Ledger
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-[#E6F3FC] dark:border-[#213652] text-[#5E7B96]">
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Reference & Note</th>
                  <th className="py-2.5 px-4 text-right">Amount (₹)</th>
                  <th className="py-2.5 px-4 text-right">Balance After</th>
                  <th className="py-2.5 px-4 text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF7FD] dark:divide-[#1E314A]">
                {cashTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-[#5E7B96]">
                      No cash conversions or payout transactions yet.
                    </td>
                  </tr>
                ) : (
                  cashTransactions.map(tx => (
                    <tr key={tx.id}>
                      <td className="py-2.5 px-4 capitalize font-medium">{tx.txType.replace(/_/g, ' ')}</td>
                      <td className="py-2.5 px-4 text-[#4D657C] dark:text-[#9CB7D1]">
                        {tx.referenceCode ? `${tx.referenceCode} · ` : ''}{tx.note}
                      </td>
                      <td className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold ${tx.amountInr >= 0 ? 'text-emerald-600' : 'text-[#142333] dark:text-white'}`}>
                        {tx.amountInr >= 0 ? `+${formatInr(tx.amountInr)}` : `-${formatInr(Math.abs(tx.amountInr))}`}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatInr(tx.balanceAfterInr)}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#5E7B96]">
                        {new Date(tx.createdAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (view === 'withdraw_money') {
    return (
      <div className="space-y-5">
        <div className="rounded-3xl bg-[#F0F9FF] dark:bg-[#122238] border border-[#CBE6F8] dark:border-[#243E5F] p-5 text-xs space-y-1.5">
          <div className="font-bold text-[#142333] dark:text-white flex items-center gap-2">
            <ShieldCheck size={16} className="text-[#32A0F2]" />
            Administrator-Verified UPI Payout Process
          </div>
          <p className="text-[#4D657C] dark:text-[#9CB7D1]">
            Automated payment gateway credentials are not enabled; payouts use a secure manual UPI verification workflow. Your full UPI ID is protected on the server and displayed masked everywhere else. Available funded budget: <strong className="font-mono tabular-nums">{formatInr(budgetAvailableInr)}</strong>.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Save / Update UPI Credentials */}
          <form
            onSubmit={handleSaveUpi}
            className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-6 space-y-4 text-xs"
          >
            <h3 className="text-sm font-bold text-[#142333] dark:text-white">1. UPI Payout Destination</h3>
            <div className="text-[#5E7B96] dark:text-[#9CB7D1]">
              Saved UPI: <strong className="font-mono text-[#142333] dark:text-white">{cashWallet.upiIdMasked || 'Not configured yet'}</strong>
              {cashWallet.accountHolderName ? ` · ${cashWallet.accountHolderName}` : ''}
            </div>
            <label className="block space-y-1">
              <span className="font-semibold">UPI ID (VPA)</span>
              <input
                type="text"
                required
                value={upiId}
                onChange={e => setUpiId(e.target.value)}
                placeholder="name@okicici / number@ybl"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Account Holder Name</span>
              <input
                type="text"
                required
                value={accountHolderName}
                onChange={e => setAccountHolderName(e.target.value)}
                placeholder="Legal beneficiary name"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
              />
            </label>
            <button
              type="submit"
              disabled={savingUpi}
              className="px-4 py-2.5 rounded-full border border-[#CBE6F8] dark:border-[#243E5F] text-[#1A73C7] dark:text-[#7ED0FF] font-semibold whitespace-nowrap shrink-0"
            >
              {savingUpi ? 'Saving...' : 'Save Secure UPI Details'}
            </button>
          </form>

          {/* Request Withdrawal */}
          <form
            onSubmit={handleRequestWithdrawal}
            className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-6 space-y-4 text-xs"
          >
            <h3 className="text-sm font-bold text-[#142333] dark:text-white">2. Request Cash Withdrawal</h3>
            <div className="font-mono tabular-nums text-[#5E7B96] dark:text-[#9CB7D1]">
              Available cash: <strong className="text-emerald-600">{formatInr(cashWallet.availableBalanceInr)}</strong> · Min withdrawal: <strong>{formatInr(globalConfig.minWithdrawalInr)}</strong>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold">Amount to Withdraw (₹ INR)</span>
              <input
                type="number"
                min={globalConfig.minWithdrawalInr}
                step="0.01"
                required
                value={withdrawAmount}
                onChange={e => setWithdrawAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-mono tabular-nums"
              />
            </label>
            <button
              type="submit"
              disabled={requestingWithdraw || !cashWallet.hasUpi || cashWallet.availableBalanceInr < globalConfig.minWithdrawalInr}
              className="px-5 py-2.5 rounded-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white font-semibold shadow-xs disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {requestingWithdraw ? 'Submitting...' : 'Submit Withdrawal Request'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // payout_history
  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E6F3FC] dark:border-[#213652] text-xs font-bold text-[#142333] dark:text-white">
          Withdrawal Requests & Verified Payout History
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-[#E6F3FC] dark:border-[#213652] text-[#5E7B96]">
                <th className="py-2.5 px-4">Request</th>
                <th className="py-2.5 px-4">UPI Destination</th>
                <th className="py-2.5 px-4 text-right">Amount</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Payment Reference</th>
                <th className="py-2.5 px-4 text-right">Requested</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF7FD] dark:divide-[#1E314A]">
              {withdrawals.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[#5E7B96]">
                    No withdrawal requests yet.
                  </td>
                </tr>
              ) : (
                withdrawals.map(w => (
                  <tr key={w.id}>
                    <td className="py-3 px-4 font-mono font-semibold">{w.requestCode}</td>
                    <td className="py-3 px-4 font-mono text-[#5E7B96]">{w.upiIdSnapshotMasked}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold">{formatInr(w.amountInr)}</td>
                    <td className="py-3 px-4 capitalize font-semibold">
                      {w.status === 'paid' ? (
                        <span className="text-emerald-600 inline-flex items-center gap-1"><CheckCircle2 size={13} /> Paid</span>
                      ) : w.status === 'rejected' || w.status === 'failed' ? (
                        <span className="text-red-600 inline-flex items-center gap-1"><AlertCircle size={13} /> {w.status}</span>
                      ) : (
                        <span className="text-amber-600 inline-flex items-center gap-1"><Clock size={13} /> {w.status.replace(/_/g, ' ')}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#4D657C] dark:text-[#9CB7D1]">
                      {w.paymentReference || 'Awaiting UPI UTR verification'}
                      {w.adminNote ? ` · ${w.adminNote}` : ''}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#5E7B96]">
                      {new Date(w.createdAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {payouts.length > 0 && (
        <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5 text-xs space-y-2">
          <div className="font-bold text-[#142333] dark:text-white">Completed Payout Receipts</div>
          {payouts.map(p => (
            <div key={p.id} className="flex flex-wrap justify-between gap-2 py-2 border-b border-[#EFF7FD] dark:border-[#1E314A] last:border-0">
              <span className="font-mono font-semibold text-emerald-600">{formatInr(p.amountInr)} · Ref {p.paymentReference}</span>
              <span className="text-[#5E7B96]">{p.payoutChannel} · {new Date(p.executedAt).toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

<script lang="ts">
  import { ArrowRight } from '@lucide/svelte';
  import type { Star } from '@mooo/shared';
  import Modal from './Modal.svelte';
  import Icon from './Icon.svelte';
  import type { FinanceView } from './viewModel/finance.js';

  let {
    financeView,
    stars = [],
    onClose = (() => {}) as () => void,
  }: {
    financeView: FinanceView;
    stars?: Star[];
    onClose: () => void;
  } = $props();

  const starsById = $derived(new Map(stars.map((star) => [star.id, star])));

  const planetIncomes = $derived(financeView.planetIncomes);
  const totalPlanetIncome = $derived(financeView.totalPlanetIncome);
  const totalTradeIncome = $derived(financeView.totalTradeIncome);
  const totalIncome = $derived(financeView.totalIncome);
  const shipUpkeeps = $derived(financeView.shipUpkeeps);
  const totalUpkeep = $derived(financeView.totalUpkeep);
  const netCredits = $derived(financeView.netCredits);
  const balance = $derived(financeView.balance);
  const emergencyFunding = $derived(financeView.emergencyFunding);
  const tradeGoodsIncome = $derived(financeView.tradeGoodsIncome);
  const totalTradeGoodsCredits = $derived(financeView.totalTradeGoodsCredits);
  const adjustedNet = $derived(financeView.adjustedNet);
  const gdpBreakdown = $derived(financeView.gdpBreakdown);

  function badgeClass(locType: string): string {
    if (locType === 'transit') return 'badge-transit';
    if (locType === 'planet') return 'badge-orbit';
    return 'badge-star';
  }
</script>

<Modal
  title="Empire Finances"
  ariaLabel="Empire Finances"
  {onClose}
  width="min(900px, calc(100vw - 2rem))"
>
  <!-- Summary bar -->
  <div class="summary-card">
    <div class="summary-item">
      <div class="summary-label">Balance</div>
      <div class="summary-value summary-coin">{balance.toFixed(1)}</div>
    </div>
    <div class="summary-divider"></div>
    <div class="summary-item">
      <div class="summary-label">Income / turn</div>
      <div class="summary-value income">+{totalIncome.toFixed(1)}</div>
    </div>
    <div class="summary-divider"></div>
    <div class="summary-item">
      <div class="summary-label">Spending / turn</div>
      <div class="summary-value spending">-{totalUpkeep.toFixed(1)}</div>
    </div>
    <div class="summary-divider"></div>
    <div class="summary-item">
      <div class="summary-label">Net</div>
      <div
        class="summary-value net {netCredits < 0 ? 'negative' : netCredits > 0 ? 'positive' : ''}"
      >
        {netCredits >= 0 ? '+' : ''}{netCredits.toFixed(1)}
      </div>
    </div>
    <div class="summary-divider"></div>
    <div class="summary-item">
      <div class="summary-label">Emergency Funding</div>
      <div class="summary-value emergency {emergencyFunding > 0 ? 'active' : ''}">
        {emergencyFunding > 0 ? (+emergencyFunding).toFixed(1) : '—'}
      </div>
    </div>
    <div class="summary-divider"></div>
    <div class="summary-item">
      <div class="summary-label">Adjusted</div>
      <div
        class="summary-value adjusted {adjustedNet < 0
          ? 'negative'
          : adjustedNet > 0
            ? 'positive'
            : ''}"
      >
        {adjustedNet >= 0 ? '+' : ''}{adjustedNet.toFixed(1)}
      </div>
    </div>
  </div>

  <!-- Planet overview -->
  <div class="section">
    <div class="section-header">
      <h3>Income ({gdpBreakdown.total} planets)</h3>
      <div class="planet-stats">
        <span class="stat-tag high">≥10 GDP: {gdpBreakdown.high}</span>
        <span class="stat-tag med">3-9 GDP: {gdpBreakdown.med}</span>
        <span class="stat-tag low">≤2 GDP: {gdpBreakdown.low}</span>
      </div>
    </div>
    {#if planetIncomes.length === 0}
      <div class="empty-message">No planets generating income.</div>
    {:else}
      <table class="data-table">
        <thead>
          <tr>
            <th>Planet</th>
            <th class="num">Star</th>
            <th class="num">GDP</th>
            <th class="num">Planet Credits</th>
            <th class="num">Trade</th>
          </tr>
        </thead>
        <tbody>
          {#each planetIncomes as p (p.planet.id)}
            <tr>
              <td>
                <span class="planet-name {p.planet.name == 'Homeworld' ? 'homeworld' : ''}">
                  {p.planet.name}
                </span>
              </td>
              <td class="num">{starsById.get(p.planet.star_id)?.name ?? p.planet.star_id}</td>
              <td class="num">{p.gdp.toFixed(1)}</td>
              <td class="num income-cred">+{p.credits.toFixed(1)}</td>
              <td class="num income-cred">+{p.tradeIncome.toFixed(1)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </div>

  <!-- Trade Goods Income -->
  <div class="section">
    <div class="section-header">
      <h3>Trade Goods ({tradeGoodsIncome.length} stars)</h3>
    </div>
    {#if tradeGoodsIncome.length === 0}
      <div class="empty-message">No trade goods generating income.</div>
    {:else}
      <table class="data-table">
        <thead>
          <tr>
            <th>Star</th>
            <th class="num">Available PP</th>
            <th class="num">Credits</th>
          </tr>
        </thead>
        <tbody>
          {#each tradeGoodsIncome as t (t.starId)}
            <tr>
              <td>{starsById.get(t.starId)?.name ?? t.starId}</td>
              <td class="num">{t.pp.toFixed(1)}</td>
              <td class="num income-cred">+{t.credits.toFixed(1)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </div>

  <!-- Ship upkeep -->
  <div class="section">
    <div class="section-header">
      <h3>Spending ({shipUpkeeps.length} ships)</h3>
    </div>
    {#if shipUpkeeps.length === 0}
      <div class="empty-message">No ships requiring upkeep.</div>
    {:else}
      <table class="data-table">
        <thead>
          <tr>
            <th>Ship</th>
            <th class="num">Hull</th>
            <th class="num">Factor</th>
            <th class="num">Location</th>
            <th class="num">Upkeep</th>
          </tr>
        </thead>
        <tbody>
          {#each shipUpkeeps as su (su.ship.id)}
            <tr>
              <td class="ship-name">{su.ship.name}</td>
              <td class="num">
                <span class="hull-tag {su.ship.design?.hull_size}"
                  >{su.ship.design?.hull_size ?? '?'}</span
                >
              </td>
              <td class="num">
                <span class="factor-badge" title={su.reason}
                  >{su.factor.toFixed(1)}x ({su.reason})</span
                >
              </td>
              <td class="num">
                <span class="location-badge {badgeClass(su.locationType)}"
                  >{#if su.isTransit}<Icon icon={ArrowRight} size="1em" />{/if}
                  {su.locationLabel}</span
                >
              </td>
              <td class="num upkeep-cred">-{su.upkeep.toFixed(1)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </div>
</Modal>

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(1, 4, 9, 0.65);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
  }

  .modal {
    width: min(800px, calc(100vw - 2rem));
    max-height: calc(100vh - 2rem);
    overflow: auto;
    padding: 1rem;
    border: 1px solid #30363d;
    border-radius: 6px;
    background: #0d1117;
  }

  .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.75rem;
  }

  .modal-header h2 {
    margin: 0;
    font-size: 1rem;
    color: #e6edf3;
  }

  .close-btn {
    background: none;
    border: none;
    color: #6b7b8d;
    font-size: 1.3rem;
    cursor: pointer;
    padding: 0.1rem 0.4rem;
  }

  .close-btn:hover {
    color: #e0e8f0;
  }

  /* Summary bar */
  .summary-card {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.75rem 1rem;
    margin-bottom: 1rem;
    background: linear-gradient(135deg, #161b22 0%, #1c2333 100%);
    border: 1px solid #30363d;
    border-radius: 6px;
    font-family: monospace;
  }

  .summary-item {
    flex: 1;
    text-align: center;
  }

  .summary-label {
    font-size: 0.7rem;
    color: #8b949e;
    text-transform: uppercase;
    margin-bottom: 0.2rem;
  }

  .summary-value {
    font-size: 1.1rem;
    font-weight: bold;
    color: #e6edf3;
    font-variant-numeric: tabular-nums;
  }

  .summary-value.summary-coin {
    color: #e3b341;
  }

  .summary-value.income {
    color: #3fb950;
  }

  .summary-value.spending {
    color: #f85149;
  }

  .summary-value.net.positive {
    color: #3fb950;
  }

  .summary-value.net.negative {
    color: #f85149;
  }

  .summary-value.emergency {
    color: #6b7b8d;
  }

  .summary-value.emergency.active {
    color: #d29922;
  }

  .summary-value.adjusted.positive {
    color: #3fb950;
  }

  .summary-value.adjusted.negative {
    color: #f85149;
  }

  .summary-divider {
    width: 1px;
    height: 2.5rem;
    background: #30363d;
  }

  /* Sections */
  .section {
    margin-bottom: 1rem;
  }

  .section-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.5rem;
    padding-bottom: 0.3rem;
    border-bottom: 1px solid #21262d;
  }

  .section-header h3 {
    margin: 0;
    font-size: 0.85rem;
    color: #c9d1d9;
  }

  .planet-stats {
    display: flex;
    gap: 0.5rem;
  }

  .stat-tag {
    font-size: 0.7rem;
    padding: 0.1rem 0.4rem;
    border-radius: 3px;
    font-family: monospace;
  }

  .stat-tag.high {
    background: #122d1a;
    color: #3fb950;
    border: 1px solid #238636;
  }

  .stat-tag.med {
    background: #1c2333;
    color: #58a6ff;
    border: 1px solid #1f6feb;
  }

  .stat-tag.low {
    background: #2d1f10;
    color: #d29922;
    border: 1px solid #9e6a03;
  }

  /* Data tables */
  .data-table {
    width: 100%;
    border-collapse: collapse;
    font-family: monospace;
    font-size: 0.8rem;
  }

  .data-table thead th {
    text-align: left;
    padding: 0.35rem 0.5rem;
    border-bottom: 1px solid #30363d;
    color: #8b949e;
    font-weight: normal;
    font-size: 0.7rem;
    text-transform: uppercase;
  }

  .data-table thead th.num {
    text-align: right;
  }

  .data-table tbody td {
    padding: 0.3rem 0.5rem;
    border-bottom: 1px solid #21262d;
    color: #c9d1d9;
    vertical-align: middle;
  }

  .data-table tbody td.num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .planet-name {
    color: #e6edf3;
  }

  .planet-name.homeworld {
    color: #d2a8ff;
  }

  .ship-name {
    color: #e6edf3;
  }

  .income-cred {
    color: #3fb950;
  }

  .upkeep-cred {
    color: #f85149;
  }

  .empty-message {
    text-align: center;
    padding: 1.5rem;
    color: #6b7b8d;
    font-family: monospace;
    font-size: 0.8rem;
  }

  /* Badges */
  .hull-tag {
    display: inline-block;
    padding: 0.1rem 0.35rem;
    background: #21262d;
    border-radius: 3px;
    font-size: 0.7rem;
    color: #8b949e;
    text-transform: uppercase;
  }

  .hull-tag.tiny {
    color: #a5d6ff;
  }
  .hull-tag.small {
    color: #79c0ff;
  }
  .hull-tag.medium {
    color: #58a6ff;
  }
  .hull-tag.large {
    color: #d2a8ff;
  }
  .hull-tag.huge {
    color: #f778ba;
  }
  .hull-tag.gigantic {
    color: #ff7b72;
  }

  .factor-badge {
    font-size: 0.75rem;
    font-family: monospace;
    color: #8b949e;
  }

  .location-badge {
    font-size: 0.75rem;
  }

  .badge-transit {
    color: #d29922;
  }

  .badge-orbit {
    color: #58a6ff;
  }

  .badge-star {
    color: #c9d1d9;
  }
</style>

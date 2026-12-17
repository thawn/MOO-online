<script lang="ts">
  import type {
    Ship,
    ShipHullSize,
    ShipComponent,
    Star,
    PlanetWithStats,
    Player,
    PlanetSpecialBonus,
    ShipBuildQueueItem,
  } from '@mooo/shared';
  import {
    computeShipUpkeep,
    computeShipUpkeepFactor,
    computeCreditGeneration,
    computeEmergencyFunding,
    computeStarShipOutputs,
    computePpBreakdown,
    applyShipRepairs,
  } from '@mooo/shared';
  let {
    ships,
    stars = [],
    planets = [],
    player = null,
    planetSpecials = [],
    hullSizes = [],
    shipComponents = [],
    currentPlayer,
    techBonuses = {},
    shipBuildQueues = {},
    tradeIncomeByPlanet = {},
    onClose = (() => {}) as () => void,
  }: {
    ships: Ship[];
    stars?: Star[];
    planets?: PlanetWithStats[];
    player?: Player | null;
    planetSpecials?: PlanetSpecialBonus[];
    hullSizes?: ShipHullSize[];
    shipComponents?: ShipComponent[];
    currentPlayer: number;
    techBonuses?: Record<string, number>;
    shipBuildQueues?: Record<string, ShipBuildQueueItem[]>;
    tradeIncomeByPlanet?: Record<string, number>;
    onClose: () => void;
  } = $props();

  const starsById = $derived(new Map(stars.map((s) => [s.id, s])));
  const planetsById = $derived(new Map(planets.map((p) => [p.id, p])));
  const ownedPlanetIds = $derived(
    new Set(planets.filter((p) => p.owner_id === currentPlayer).map((p) => p.id))
  );
  const ownedStarIds = $derived(
    new Set(planets.filter((p) => p.owner_id === currentPlayer).map((p) => p.star_id))
  );
  const opponentStarIds = $derived(
    new Set(
      planets
        .filter((p) => p.owner_id !== null && p.owner_id !== currentPlayer)
        .map((p) => p.star_id)
    )
  );

  // Per-planet credit income
  interface PlanetIncome {
    planet: PlanetWithStats;
    gdp: number;
    credits: number;
    tradeIncome: number;
  }

  const planetIncomes = $derived.by(() => {
    const ps: PlanetSpecialBonus[] = planetSpecials ?? [];
    return planets
      .filter((p) => p.owner_id === currentPlayer)
      .map((p): PlanetIncome => {
        const stats = p.stats ?? { current_gdp: 0 };
        const c = computeCreditGeneration(p, player!, ps, techBonuses);
        return {
          planet: p,
          gdp: stats.current_gdp,
          credits: c,
          tradeIncome: tradeIncomeByPlanet[String(p.id)] ?? 0,
        };
      })
      .sort((a, b) => b.credits - a.credits);
  });

  const totalPlanetIncome = $derived(planetIncomes.reduce((s, p) => s + p.credits, 0));
  const totalTradeIncome = $derived(planetIncomes.reduce((s, p) => s + p.tradeIncome, 0));
  const totalIncome = $derived(totalPlanetIncome + totalTradeIncome + totalTradeGoodsCredits);

  // Per-ship upkeep
  interface ShipUpkeep {
    ship: Ship;
    upkeep: number;
    location: string;
    locationType: string;
    factor: number;
    reason: string;
  }

  const shipUpkeeps = $derived(
    ships
      .filter((s) => s.owner_id === currentPlayer)
      .map((s): ShipUpkeep => {
        if (!s.design) {
          return {
            ship: s,
            upkeep: 0,
            location: '?',
            locationType: s.location_type,
            factor: 1,
            reason: 'unknown',
          };
        }
        const isOwnStar =
          s.location_type === 'planet'
            ? ownedPlanetIds.has(s.location_id)
            : s.location_type === 'star'
              ? ownedStarIds.has(s.location_id)
              : false;
        const isTransit = s.location_type === 'transit';
        const isNeutralStar =
          !isTransit && s.location_type === 'star'
            ? !ownedStarIds.has(s.location_id) && !opponentStarIds.has(s.location_id)
            : !isTransit && s.location_type === 'planet'
              ? !ownedPlanetIds.has(s.location_id)
              : false;
        const upk = computeShipUpkeep(
          { ...s, design: s.design },
          isOwnStar,
          isNeutralStar,
          isTransit,
          s.is_blockading,
          hullSizes,
          shipComponents
        );
        const { factor, reason } = computeShipUpkeepFactor(
          isOwnStar,
          isNeutralStar,
          isTransit,
          s.is_blockading
        );
        let loc = '?';
        if (s.location_type === 'transit') {
          const dest = starsById.get(s.dest_star_id ?? 0);
          loc = `→ ${dest?.name ?? '?'}`;
        } else if (s.location_type === 'planet') {
          const pl = planetsById.get(s.location_id);
          loc = pl?.name ?? '?';
        } else {
          const st = starsById.get(s.location_id);
          loc = st?.name ?? '?';
        }
        return {
          ship: s,
          upkeep: upk,
          location: loc,
          locationType: s.location_type,
          factor,
          reason,
        };
      })
      .sort((a, b) => b.upkeep - a.upkeep)
  );

  const totalUpkeep = $derived(shipUpkeeps.reduce((s, sh) => s + sh.upkeep, 0));
  const netCredits = $derived(totalIncome - totalUpkeep);
  const balance = $derived(player?.credits ?? 0);

  const emergencyFundingData = $derived.by(() => {
    const postNetBalance = balance + totalPlanetIncome + totalTradeIncome - totalUpkeep;
    if (postNetBalance >= 0)
      return { creditsGenerated: 0, starPpConsumed: new Map<number, number>() };
    if (!player) return { creditsGenerated: 0, starPpConsumed: new Map<number, number>() };
    const owned = planets.filter((p) => p.owner_id === currentPlayer);
    const planetsByStar = new Map<number, PlanetWithStats[]>();
    for (const p of owned) {
      const group = planetsByStar.get(p.star_id) ?? [];
      group.push(p);
      planetsByStar.set(p.star_id, group);
    }
    const starOutputs = computeStarShipOutputs(planetsByStar, player, techBonuses, planetSpecials);
    return computeEmergencyFunding(-postNetBalance, starOutputs);
  });

  const emergencyFunding = $derived(emergencyFundingData.creditsGenerated);

  interface TradeGoodsStar {
    starId: number;
    pp: number;
    credits: number;
  }

  const tradeGoodsIncome = $derived.by(() => {
    const ps: PlanetSpecialBonus[] = planetSpecials ?? [];
    if (!player) return [];
    const shipBuildQueuesMap: Record<string, ShipBuildQueueItem[]> = shipBuildQueues ?? {};
    const owned = planets.filter((p) => p.owner_id === currentPlayer);
    const planetsByStar = new Map<number, PlanetWithStats[]>();
    for (const p of owned) {
      const group = planetsByStar.get(p.star_id) ?? [];
      group.push(p);
      planetsByStar.set(p.star_id, group);
    }
    const starOutputs = computeStarShipOutputs(planetsByStar, player, techBonuses, ps);
    const starOutputMap = new Map(starOutputs.map((s) => [s.starId, s.pp]));

    const damagedShipsByStar = new Map<number, Ship[]>();
    for (const s of ships) {
      if (s.owner_id !== currentPlayer) continue;
      if (s.hp >= s.max_hp) continue;
      if (!s.design) continue;
      let starId: number | null = null;
      if (s.location_type === 'star') {
        starId = s.location_id;
      } else if (s.location_type === 'planet') {
        const pl = planetsById.get(s.location_id);
        if (pl) starId = pl.star_id;
      }
      if (starId !== null && ownedStarIds.has(starId)) {
        const group = damagedShipsByStar.get(starId) ?? [];
        group.push(s);
        damagedShipsByStar.set(starId, group);
      }
    }

    const result: TradeGoodsStar[] = [];
    for (const { starId } of starOutputs) {
      const queueItems = shipBuildQueuesMap[String(starId)] ?? [];
      const tgCount = queueItems.filter((item) => item.is_trade_goods).length;
      if (tgCount === 0) continue;

      const totalPp = starOutputMap.get(starId) ?? 0;
      const emergencyPp = emergencyFundingData.starPpConsumed.get(starId) ?? 0;

      const damagedShips = damagedShipsByStar.get(starId) ?? [];
      const ppAfterEmergency = Math.max(0, totalPp - emergencyPp);
      const repairResult =
        damagedShips.length > 0
          ? applyShipRepairs(damagedShips, ppAfterEmergency, hullSizes, shipComponents)
          : { pointsUsed: 0 };

      const ppAfterRepair = Math.max(0, ppAfterEmergency - repairResult.pointsUsed);

      const breakdown = computePpBreakdown(ppAfterRepair, 0, tgCount);
      if (breakdown.tradeGoodsCredits > 0) {
        result.push({ starId, pp: ppAfterRepair, credits: breakdown.tradeGoodsCredits });
      }
    }
    return result;
  });

  const totalTradeGoodsCredits = $derived(tradeGoodsIncome.reduce((s, t) => s + t.credits, 0));

  const adjustedNet = $derived(netCredits + emergencyFunding);

  // Planet count by GDP range
  const gdpBreakdown = $derived.by(() => {
    const owned = planets.filter((p) => p.owner_id === currentPlayer);
    let high = 0,
      med = 0,
      low = 0;
    for (const p of owned) {
      const g = p.stats?.current_gdp ?? 0;
      if (g >= 10) high++;
      else if (g >= 3) med++;
      else low++;
    }
    return { high, med, low, total: owned.length };
  });

  function badgeClass(locType: string): string {
    if (locType === 'transit') return 'badge-transit';
    if (locType === 'planet') return 'badge-orbit';
    return 'badge-star';
  }
</script>

<div class="modal-backdrop" role="presentation" onclick={onClose}>
  <div
    class="modal"
    role="dialog"
    aria-modal="true"
    aria-label="Empire Finances"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => {
      if (e.key === 'Escape') onClose();
    }}
  >
    <div class="modal-header">
      <h2>Empire Finances</h2>
      <button class="close-btn" onclick={onClose} aria-label="Close">&times;</button>
    </div>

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
                  <span class="location-badge {badgeClass(su.locationType)}">{su.location}</span>
                </td>
                <td class="num upkeep-cred">-{su.upkeep.toFixed(1)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
    </div>
  </div>
</div>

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

<script lang="ts">
  import type { Star, StarTypeConfig } from "@mooo/shared";

  let {
    star,
    starTypeConfig,
    isExplored,
  }: {
    star: Star;
    starTypeConfig: StarTypeConfig[];
    isExplored: boolean;
  } = $props();

  const starConfig = $derived(
    starTypeConfig.find((sc) => sc.type === star.type) ?? null,
  );

  /** Handle image load errors by falling back to a default star image. */
  function handleImageError(e: Event): void {
    (e.currentTarget as HTMLImageElement).src = '/images/stars/yellow.jpg';
  }
</script>

<div class="star-panel">
  <div class="star-header">
    <img
      class="star-image"
      src="/images/stars/{star.type}.jpg"
      alt="{star.type} star"
      onerror={handleImageError}
    />
    <div class="star-details">
      <h2 class="star-name">{star.name}</h2>
      <span class="star-type">{star.type.replace("-", " ")}</span>
    </div>
  </div>

  {#if starConfig && !isExplored && starConfig.description?.trim()}
    <p class="star-description">{starConfig.description}</p>
  {/if}
</div>

<style>
  .star-panel {
    padding: 1rem;
    background: #0d1117;
    border: 1px solid #30363d;
    border-radius: 4px;
    color: #c9d1d9;
    font-family: monospace;
  }

  .star-header {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-bottom: 0.5rem;
  }

  .star-image {
    width: auto;
    height: 100px;
  }

  .star-details {
    display: flex;
    flex-direction: column;
  }

  .star-name {
    margin: 0;
    font-size: 1.1rem;
    color: #e6edf3;
  }

  .star-type {
    font-size: 0.8rem;
    color: #8b949e;
    text-transform: capitalize;
  }

  .star-description {
    font-size: 0.78rem;
    color: #8b949e;
    line-height: 1.4;
    margin: 0.25rem 0;
    font-style: italic;
  }
</style>

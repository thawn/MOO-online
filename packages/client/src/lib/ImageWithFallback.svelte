<script lang="ts">
  /**
   * Displays an image with automatic fall-back when the primary URL fails to load.
   * Eliminates duplicate onerror handlers across App, PlanetPanel, StarPanel.
   */
  let {
    src,
    fallback,
    alt,
    className = '',
  }: {
    /** Primary image source URL. */
    src: string;
    /** Image source used when the primary fails to load. */
    fallback: string;
    /** Alt text for the image. */
    alt: string;
    /** CSS class names applied to the <img> element. */
    className?: string;
  } = $props();

  function handleError(e: Event): void {
    const el = e.currentTarget as HTMLImageElement;
    if (el.src !== new URL(fallback, document.baseURI).href) {
      el.src = fallback;
    }
  }
</script>

<img class={className} src={src} alt={alt} onerror={handleError} />

<style>
  /* Size classes for planet images, applied via className, must be :global so parent CSS
   * that also uses these selectors remains consistent. */
  :global(.planet-image),
  :global(.planet-image-tiny),
  :global(.planet-image-small),
  :global(.planet-image-medium),
  :global(.planet-image-large),
  :global(.planet-image-huge),
  :global(.unowned-planet-image),
  :global(.star-image) {
    flex-shrink: 0;
  }

  :global(.planet-image) {
    border-radius: 50%;
    object-fit: cover;
    border: 2px solid #30363d;
  }

  :global(.planet-image-tiny) {
    width: 48px;
    height: 48px;
  }

  :global(.planet-image-small) {
    width: 56px;
    height: 56px;
  }

  :global(.planet-image-medium) {
    width: 64px;
    height: 64px;
  }

  :global(.planet-image-large) {
    width: 72px;
    height: 72px;
  }

  :global(.planet-image-huge) {
    width: 88px;
    height: 88px;
  }

  :global(.unowned-planet-image) {
    border-radius: 50%;
    object-fit: cover;
    border: 2px solid #30363d;
  }

  :global(.star-image) {
    width: auto;
    height: 100px;
  }

  :global(.star-image-tab) {
    width: 96px;
    height: 48px;
    object-fit: contain;
  }
</style>

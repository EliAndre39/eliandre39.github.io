// Clips that belong together start together and loop together. No autoplay for people who prefer less motion.
{
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const all = [...document.querySelectorAll('video[autoplay]')];
  const quiet = () => { if (still.matches) all.forEach(v => { v.autoplay = false; v.loop = false; v.pause(); v.controls = !v.closest('.film'); }); };
  quiet(); still.addEventListener('change', quiet);
  for (const pair of document.querySelectorAll('.pair')) {
    const v = [...pair.querySelectorAll('video[data-sync]')];
    if (v.length < 2) continue;
    v.forEach(x => x.loop = false);
    const again = () => { if (!still.matches && v.every(x => x.ended || x.paused)) v.forEach(x => { x.currentTime = 0; x.play().catch(() => {}); }); };
    v.forEach(x => x.addEventListener('ended', () => setTimeout(again, 900)));
  }
}

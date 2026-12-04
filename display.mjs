const heights = /^(?:FH[LR]|T[FSR][LR]|TM[LR]|RH[LR]|SH[LR]|[FSB]D[LR]|CH|TS)$/;

export function channelLayout(channels) {
  if (!channels?.length) return '';
  const labels = channels.filter(channel => channel.active).map(channel => channel.label);
  if (!labels.length) return '';
  const bass = labels.filter(label => ['LFE', 'SW'].includes(label)).length;
  const height = labels.filter(label => heights.test(label)).length;
  const bed = labels.filter(label => !['LFE', 'SW', 'EXT'].includes(label) && !heights.test(label) && !label.startsWith('#')).length;
  return bed ? `${bed}.${bass}${height ? `.${height}` : ''}` : '';
}

const modeDetails = [
  [/^Stereo$/i, 'STEREO'],
  [/^Multi Ch In$/i, 'MULTI IN'],
  [/dolby|dsurr/i, 'DOLBY'],
  [/neural/i, 'NEURAL:X'],
  [/^Multi Ch Stereo$/i, 'MCH ST.'],
  [/^Direct$/i, 'DIRECT'],
  [/^Pure Direct$/i, 'PURE DIR'],
];

/** Libellé court (8 caractères) d’un mode son Denon. */
export function modeLabel(name) {
  if (!name) return '';
  return modeDetails.find(([pattern]) => pattern.test(name))?.[1] ?? name.toUpperCase().slice(0, 8);
}

export function rankModes(modes, layout) {
  const match = (name) => modeDetails.findIndex(([pattern]) => pattern.test(name));
  const rank = (mode) => match(mode.name) < 0 ? modeDetails.length : match(mode.name);
  return [...modes].sort((a, b) => rank(a) - rank(b)).map(mode => {
    const details = modeDetails[match(mode.name)];
    const label = details?.[1] === 'MULTI IN' && layout ? `${layout} IN`.slice(0, 8) : details?.[1] ?? mode.name.slice(0, 8);
    return { ...mode, label };
  });
}

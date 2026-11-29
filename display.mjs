const heights = /^(?:FH[LR]|T[FSR][LR]|TM[LR]|RH[LR]|SH[LR]|[FSB]D[LR]|CH|TS)$/;
const homeSpeakers = ['FL', 'C', 'FR', 'SW', 'SL', 'SR'];

export function speakerHome(channels) {
  return homeSpeakers.map(label => {
    const active = channels ? channels.some(channel => channel.label === label && channel.active) : null;
    const square = active === null ? '?' : active ? 'X' : ' ';
    return { label, active, text: `${label} [${square}]` };
  });
}

export function channelLayout(channels) {
  if (!channels?.length) return '';
  const labels = channels.filter(channel => channel.active).map(channel => channel.label);
  if (!labels.length) return '';
  const bass = labels.filter(label => ['LFE', 'SW'].includes(label)).length;
  const height = labels.filter(label => heights.test(label)).length;
  const bed = labels.filter(label => !['LFE', 'SW', 'EXT'].includes(label) && !heights.test(label) && !label.startsWith('#')).length;
  return bed ? `${bed}.${bass}${height ? `.${height}` : ''}` : '';
}

export function compactChannels(channels) {
  const labels = (channels ?? []).filter(channel => channel.active).map(channel => channel.label);
  const lines = ['', ''];
  let shown = 0;
  for (const label of [...labels].sort((a, b) => b.length - a.length)) {
    const index = lines.findIndex(line => line.length + (line ? 1 : 0) + label.length <= 8);
    if (index === -1) continue;
    lines[index] = lines[index] ? `${lines[index]} ${label}` : label;
    shown++;
  }
  if (shown < labels.length && lines[1]) {
    const available = lines[1].split(' ');
    if (lines[1].length > 6) available.pop();
    lines[1] = [...available, '+'].join(' ');
  }
  return lines.map(line => line || (labels.length ? '' : '—'));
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

export function rankModes(modes, layout) {
  const match = (name) => modeDetails.findIndex(([pattern]) => pattern.test(name));
  const rank = (mode) => match(mode.name) < 0 ? modeDetails.length : match(mode.name);
  return [...modes].sort((a, b) => rank(a) - rank(b)).map(mode => {
    const details = modeDetails[match(mode.name)];
    const label = details?.[1] === 'MULTI IN' && layout ? `${layout} IN`.slice(0, 8) : details?.[1] ?? mode.name.slice(0, 8);
    return { ...mode, label };
  });
}

// A small BrainVision recording as three Files: 4 seconds of Cz and O1 at 250 Hz, sample i of channel c being 100 c + i % 100.
export function night({ orientation = 'MULTIPLEXED', format = 'INT_16', name = 'night', extra = '', points = 1000 } = {}) {
  const Kind = { INT_16: Int16Array, INT_32: Int32Array, IEEE_FLOAT_32: Float32Array }[format], v = new Kind(2 * points);
  for (let i = 0; i < points; i++) for (const c of [0, 1]) v[orientation === 'VECTORIZED' ? c * points + i : 2 * i + c] = 100 * c + i % 100;
  const vhdr = `Brain Vision Data Exchange Header File Version 1.0\r\n[Common Infos]\r\nCodepage=UTF-8\r\nDataFile=${name}.eeg\r\nMarkerFile=${name}.vmrk\r\nDataFormat=BINARY\r\nDataOrientation=${orientation}\r\nNumberOfChannels=2\r\nSamplingInterval=4000\r\n${extra}[Binary Infos]\r\nBinaryFormat=${format}\r\n[Channel Infos]\r\nCh1=Cz,,0.5,µV\r\nCh2=O1,,0.001,mV\r\n`;
  const vmrk = `Brain Vision Data Exchange Marker File, Version 1.0\r\n[Common Infos]\r\nDataFile=${name}.eeg\r\n[Marker Infos]\r\nMk1=New Segment,,1,1,0,20240229101500000000\r\nMk2=Stimulus,S  1,251,1,0\r\nMk3=Comment,eyes\\1 closed,501,125,0\r\n`;
  return [new File([vhdr], `${name}.vhdr`), new File([vmrk], `${name}.vmrk`), new File([v], `${name}.eeg`)];
}

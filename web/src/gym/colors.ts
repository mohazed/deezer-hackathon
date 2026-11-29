/** One colour per exercise (Cadence colour set), shared by the setup grid and the session pages. */
export const EX_COLORS = ['#A238FF', '#FF4FA3', '#3D8BFF', '#2EE6A6', '#FF8A3D', '#FFD23F'];
export const exColor = (i: number) => EX_COLORS[((i % EX_COLORS.length) + EX_COLORS.length) % EX_COLORS.length];

const cov = (hash: string) => `https://cdn-images.dzcdn.net/images/cover/${hash}/120x120-000000-80-0-0.jpg`;
/** One famous album cover per exercise (Deezer covers), in place of a numbered square. */
export const EX_ALBUMS: { cover: string; album: string; artist: string }[] = [
  { cover: cov('7ce6b8452fae425557067db6e6a1cad5'), album: 'DAMN.', artist: 'Kendrick Lamar' },
  { cover: cov('5718f7c81c27e0b2417e2a4c45224f8a'), album: 'Discovery', artist: 'Daft Punk' },
  { cover: cov('1bd8913c9577f0c1535ba0e82eddcf45'), album: 'Illmatic', artist: 'Nas' },
  { cover: cov('f0282817b697279e56df13909962a54a'), album: 'Nevermind', artist: 'Nirvana' },
  { cover: cov('0d9a24d054cbc5ab11843beed9f1422b'), album: '2001', artist: 'Dr. Dre' },
  { cover: cov('fd00ebd6d30d7253f813dba3bb1c66a9'), album: 'After Hours', artist: 'The Weeknd' },
  { cover: cov('7143c2cd04a78c9c969d230c69465a03'), album: 'Ready to Die', artist: 'The Notorious B.I.G.' },
  { cover: cov('5e61e8290a4d1d64ca58920656c9602d'), album: 'Californication', artist: 'Red Hot Chili Peppers' },
  { cover: cov('8f4dd4d8abf85ceda96b6b4adf217590'), album: "Get Rich or Die Tryin'", artist: '50 Cent' },
  { cover: cov('b5be27644d505bad7bdb516fe4165475'), album: 'good kid, m.A.A.d city', artist: 'Kendrick Lamar' },
  { cover: cov('033a271b5ec10842c287827c39244fb5'), album: 'Hybrid Theory', artist: 'Linkin Park' },
  { cover: cov('88745de8073d0cebfd86ee856b39ab9e'), album: 'Tha Carter III', artist: 'Lil Wayne' },
  { cover: cov('8c6578a2099561992fb7544e6826f767'), album: 'Graduation', artist: 'Kanye West' },
  { cover: cov('91276466fbc876d96be9e6926060af60'), album: 'Good Girl Gone Bad', artist: 'Rihanna' },
];
export const exAlbum = (i: number) => EX_ALBUMS[((i % EX_ALBUMS.length) + EX_ALBUMS.length) % EX_ALBUMS.length];

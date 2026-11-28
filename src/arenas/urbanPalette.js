// Base material colors for the urban look, shared by every arena so the environment
// stays one muted, consistent family. These are *material* colors: lighting and tone
// mapping shape the final image, so values here were tuned under the DAY mood.
//
// Visual hierarchy this palette serves:
//   environment (muted, desaturated)  <  decorative props (secondary)
//   <  pickups & hazards (bright, color-coded)  <  vehicles (vivid)  ·  weapon FX bright but brief

export const URBAN = {
  asphalt: '#414b57',
  asphaltLight: '#4a5560',   // patched lanes, parking lots
  asphaltDark: '#38414c',    // wear, tyre tracks
  sidewalk: '#a8afb5',
  sidewalkDark: '#959ca3',   // slab joints, plaza paving variation
  curb: '#bcc1c5',           // curb edge catches the light
  wall: 0xd4d0c6,
  wallVariants: [0xd4d0c6, 0xcdc9bf, 0xdad7cf, 0xc7c4bb, 0xd0cfc9],
  accent: 0x788b9d,
  window: '#29394c',
  marking: '#e5e3db',
  yellowLine: '#d9b45c',
  vegetation: 0x617e65,
  vegetationDark: 0x52705a,
  concrete: 0xb9b8b1,        // barriers, walls, ramps
  concreteDark: 0x8e9094,
  steel: 0x6c7682,
  outer: 0x6f7780,           // ground beyond the play area
};

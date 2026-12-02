# Roometry (React)

[Open the room planner](https://seyatrades.github.io/Roometry-React/) · [Flutter version](https://github.com/SeyaTrades/Roometry-Flutter)

Will a sofa fit next to your table? Pick a room in **Studio**, tap a piece of furniture, and drag it into place. Switch from **Top Plan** to **Wall** to see how it looks from the side. The total at the top uses sample prices in pesos. The catalog has 100 pieces; the IKEA Philippines links and prices were checked on 30 Nov 2026 (see `CATALOG_CHECK.md`), and the other stores' prices are samples.

To change the shape of the room, tap **Floor Plan** in Studio. Drag a wall to move all of it, or drag one of its dots to move just that part and make an L, T, U or stepped room. **Add Attached Space** hangs another room off any outside wall, and **Add Window**, **Add Door** and **Add Opening** put them on the wall you tapped. Windows and doors show in both the Top Plan and the Wall views. Drag a piece of furniture onto a table or shelf and it stacks on top and travels with it; pieces that would hit each other or the ceiling stay where they were.

If you want a room to start with, open **Discover → Lookbooks** and tap **Remix** on one you like. To keep your layout, open **Account**, tap **Use demo account**, then go back to **Studio** and tap **Save**. Your saved rooms stay in the browser or on the device where you made them.

## Run it on your computer

Roometry uses React Native and Expo. Install Node.js 24.3 or later in the 24.x series, then run these commands in the project folder.

```sh
npm ci
npm run web
```

Use `npm start` to run it with Expo Go for SDK 58. Run `npm test` to check the room sizes, floor plans, doors and windows, furniture stacking and placement, prices, and saved rooms.

## Update the website

The website is served by GitHub Pages from this repo's `gh-pages` branch. To publish a new version, build the web app for the `/Roometry-React` address and put the `dist` folder on that branch. In PowerShell:

```powershell
Set-Content app.config.js "module.exports = ({ config }) => ({ ...config, experiments: { ...config.experiments, baseUrl: '/Roometry-React' } });"
npx expo export --platform web
Remove-Item app.config.js
```

Then copy everything in `dist` to the `gh-pages` branch, keeping its `.nojekyll` file and `licenses` folder, and push. (`vercel.json` is kept in case you move the site to Vercel.)

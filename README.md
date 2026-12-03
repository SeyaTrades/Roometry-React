# Roometry (React)

[Open the room planner](https://seyatrades.github.io/Roometry-React/) · [Flutter version](https://github.com/SeyaTrades/Roometry-Flutter)

Will a sofa fit next to your table? Pick a room in **Studio**, tap a piece of furniture, and drag it into place. Switch from **Top Plan** to **Wall** to see how it looks from the side. The total at the top uses sample prices in pesos. The catalog has 100 pieces. Their IKEA Philippines links and prices were checked on 30 Nov 2026 (see `CATALOG_CHECK.md`); the other stores' prices are samples.

To change the shape of the room, tap **Floor Plan** in Studio. Drag a wall to move all of it, or drag one of its dots to move just that part and make an L, T, U or stepped room. **Add Attached Space** hangs another room off any outside wall, and **Add Window**, **Add Door** and **Add Opening** put them on the wall you tapped. Windows and doors show in both the Top Plan and the Wall views. Drag a piece of furniture onto a table or shelf and it stacks on top and travels with it; pieces that would hit each other or the ceiling stay where they were.

Roometry opens on a sign-in page. Create an account with a display name, email and password, then sign in to reach **Studio**. If you want a room to start with, open **Discover → Lookbooks** and tap **Remix** on one you like. Tap **Save** in Studio to keep your layout. Rooms and settings are saved to your account in a Supabase database, so they open on any device and in both the React and Flutter versions, and other accounts can't see them unless you mark a room as public.


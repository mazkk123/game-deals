# Game deals

A phone-first page that compares PC game prices across Steam and authorised key shops, with review scores from several sites, trailers, bundles, offer end times, filters, sharing, and saved, wishlist, owned and played lists. Plain HTML, CSS and JavaScript with no build step.

## Put it online

1. Push this folder to the `main` branch of a GitHub repository.
2. In Settings, Pages, choose "Deploy from a branch", then `main` and `/ (root)`.
3. In Actions, open "Update game catalogue" and run it once. It then runs every six hours.

To run it on a computer: `python3 -m http.server`, then open http://localhost:8000.

## Where the data comes from

- Prices, all-time lows and Metacritic scores: CheapShark. The refresh buttons ask it directly from the browser.
- Covers, trailers, tags, age ratings, bundles and offer end times: Steam, collected by `feed/feed.mjs` (Node 20 or later).
- Press scores: the review table in each game's Wikipedia article (text under CC BY-SA). If Wikipedia is busy, the script leaves the rest for its next run.

Age ratings are ESRB where Steam has one, otherwise Germany's USK rating or Steam's own German rating. Prices are in US dollars.

Lists and pasted Steam data stay in that browser. Nothing is sent anywhere.

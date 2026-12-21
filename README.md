# 星光樂園修復社 Starlight Park Restoration

療癒修復 × 機械解謎 × 樂園經營。玩家繼承祖父留下的荒廢微縮遊樂園，與園貓「星星」逐座清洗、修復、上漆、試車，讓六座設施重新運轉、亮燈，迎回遊客，最後舉辦星光祭典。

目標平台：CrazyGames（直式優先，桌機可玩）。Three.js 程序化低多邊形、WebAudio 程序音效、無外部資產。

## 遊玩

以任意靜態伺服器託管本目錄後開啟 `index.html`（V5 主線）。舊版仍是單一檔案：`index.html?classic`。滑鼠與觸控皆可，介面繁中／英文可切換。

## 內容

- 6 章設施：旋轉木馬、咖啡杯、摩天輪、小火車、鬼屋、旋轉飛椅
- 每章流程：診斷 → 清潔 → 拆裝修復 → 上漆 → 試車 → 開幕
- 園區總覽、解鎖經濟、門票收入、每日委託、裝飾、星級結算、存檔

## V5 可行走的空園（開發中，主線）

`index.html` 會轉到 `park.html`：從維修側門走進空無一人的樂園，修 R01 接線箱、木馬連動盤、咖啡杯傳動與檢票機，
自己拉開園桿，才迎來第一批遊客（第一夜 3 分鐘試營運，沿用 V3 調度）。需要用網頁伺服器開（GLB 模型與 ES 模組不能從 file:// 讀）。
規則、數值與尚未完成的部分見 [docs/V5-walkable-park.md](docs/V5-walkable-park.md)。網址加 `?classic` 回到舊版。

## V3 夜班原型

園區頂端按「🎡 夜班」進入《最後一班摩天輪》夜班原型：木馬、咖啡杯、摩天輪三座、5 格電、雙孔票與分流、兩題維修。
網址加 `?night` 直接開夜班選單、`?night=1940` 直接載入 19:40 測試存檔；`nightshift/dev.html` 是不需要 WebGL 的平面測試頁。
規則與平衡數值見 [docs/night-shift-prototype.md](docs/night-shift-prototype.md)，自動測試用 `npm test`。

## 文件

- [docs/Starlight_Park_V2.md](docs/Starlight_Park_V2.md)：V2.0 開發企劃規格書
- [PROJECT_STATUS.md](PROJECT_STATUS.md)：目前進度、已完成／待完成／未確認

## 狀態

V2 已依規格書重新製作完成並推送至本 repo，GitHub Pages 試玩：https://yisotsao.github.io/starlight-park-restoration/ 。正式上架 CrazyGames 前需整合 SDK（存檔 Data、廣告、語系），目前存檔為 localStorage（版本化＋舊版遷移＋失敗提示）、Collect ×2 為標示清楚的模擬。

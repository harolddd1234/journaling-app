# journaling-app

[![CI](https://github.com/harolddd1234/journaling-app/actions/workflows/ci.yml/badge.svg)](https://github.com/harolddd1234/journaling-app/actions/workflows/ci.yml)

自分が毎日使うための、スマホ向けジャーナリング（日記・体調記録）アプリです。2026年8月から使いながら改良しています。

- 端末内のDB（IndexedDB）に保存し、オフラインでも記録できる PWA
- ログインした端末どうしは Dexie Cloud で同期（スマホとPCで同じ記録を使う）
- 仕様書 [docs/app_specification.md](docs/app_specification.md) を先に更新してから実装する進め方

**デモ: https://harolddd1234.github.io/journaling-app/**
（架空のデータ入り。同期はなく、入力はそのブラウザの中にだけ保存されます。スマホでの表示を想定しています）

| 日次ページ | 月次ページ | スケジュール |
|:---:|:---:|:---:|
| <img src="docs/images/daily.png" width="240" alt="日次ページ: 今日のハイライトと、朝・午前・午後の出来事を記録したストーリー日記"> | <img src="docs/images/monthly.png" width="240" alt="月次ページ: 直近7日の記録の印と、日ごとの記録の種類を印で示す記録カレンダー"> | <img src="docs/images/schedule.png" width="240" alt="スケジュール: 理想の1日と実際の過ごし方を左右に並べた表示"> |

## 主な機能

| 画面 | 内容 |
|---|---|
| 日次ページ | 習慣トラッカー、体調ログ（睡眠・食事・カフェインなど）、睡眠日誌、出来事を時系列で書くストーリー日記。入力は自動保存 |
| 月次ページ | 今月の目標、習慣の達成表、体調ログのグラフ |
| スケジュール | 理想の1日のパターンと実際の過ごし方を並べて比べる |
| 読書メモ | 本ごとのメモ一覧と月ごとのレポート |
| 反応時間テスト | 眠気の目安を測る簡易テスト（PVT）と、直近の結果との比較 |
| データ管理 | JSONでのエクスポート・インポート（範囲指定、取り込み前の自動バックアップ） |
| クラウド同期 | メールのワンタイムコードでログイン。初回は「この端末が最初／捨ててクラウドに合わせる／やめる」から選ぶ |

## 技術スタック

- TypeScript（strict）、React 19、Vite、Tailwind CSS
- IndexedDB（Dexie）、Dexie Cloud（同期）、vite-plugin-pwa
- Vitest ＋ fake-indexeddb（DB層まで含めて自動テスト）、oxlint
- Vercel（本番）、GitHub Actions（型チェック・lint・テスト）

## 構成

```mermaid
flowchart LR
  subgraph Phone["スマホ（PWA）"]
    UI1["React UI"] --> DB1[("IndexedDB")]
  end
  subgraph PC["PC（ブラウザ）"]
    UI2["React UI"] --> DB2[("IndexedDB")]
  end
  DB1 <-- "ログイン時のみ同期" --> Cloud[("Dexie Cloud")]
  DB2 <-- "ログイン時のみ同期" --> Cloud
```

画面は常に端末内のDBを読み書きし、同期は裏で行います。ログインしなければ、端末内だけで完結して動きます。

## 設計で工夫した点

### データの移行を壊さない
- DBのスキーマは v1 から v13 まで段階的に変えてきました。データを書き換える移行は5回です（v3・5・7・10・11）。
- 同期を入れるにあたり、データを書き換える版上げは v11 を最後とし、v12 以降は版上げ時のデータ変換（`upgrade()`）を使わないことにしました。端末ごとに変換が走ると、同期されたデータと食い違うためです。代わりに、読み込み・保存・インポートで新旧どちらの形も受け付けます。この禁止は [src/db/schema.test.ts](src/db/schema.test.ts) で検査しています。

### 他の端末の変更を上書きしない
- 日次ページは、ページ全体ではなく**変えた項目だけ**を書き込みます（[src/lib/dailyPageDiff.ts](src/lib/dailyPageDiff.ts)、[src/db/dailyPages.ts](src/db/dailyPages.ts)）。開いている間に別の端末で更新された項目は、画面に読み直します。
- 同期と競合の解決そのものは Dexie Cloud の機能です。このアプリでは、その上で「どの単位で書き込むか」「初めて同期するとき、手元のデータをどう扱うか」を決めて作っています。

### 同期の方式を比べて選んだ
- Supabase などに同期処理を自作する案と比べました。削除の記録、未送信の変更の管理、競合の解決をすべて自作すると、「データが黙って消える」経路を潰しきる負担が大きくなります。個人の使い方（スマホとPCを交互に使う）では見合わないと判断し、Dexie Cloud を選びました。経緯は仕様書の更新履歴に残しています。

### 設定ミスを本番に出さない
- 本番ビルドで同期先のURLが空や不正な形なら、ビルドを止めます（[src/lib/cloudUrlCheck.ts](src/lib/cloudUrlCheck.ts)）。前の版が配られ続けるので、壊れた版は届きません。
- 同期先のURLは配布するJSに含まれるため、秘密情報としては扱っていません。データを守るのは、登録済みのメールアドレスだけがログインできる設定と、接続元の許可リストです。

## 開発の進め方
- 仕様書を単一の情報源とし、仕様を変えるときは先に仕様書を更新してから実装します。
- 実装には AI エージェント（Claude Code）を使っています。ルールは [CLAUDE.md](CLAUDE.md) に置いています。方針と設計の判断は自分で行い、実装前には「UI/UX」と「シニアエンジニア」の2つの観点でレビューさせ、その結果を見て採否を決めます。

## 動かし方

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # 自動テスト
npm run lint
npm run build
```

環境変数 `VITE_DEXIE_CLOUD_URL` を設定しなければ、同期なし（端末内保存のみ）で動きます。

## ディレクトリ

```
src/
  db/        スキーマ・移行・保存処理・同期の状態
  features/  画面（daily, monthly, schedule, reading, pvt, importData, cloud, settings）
  lib/       日付・差分・集計などの純粋関数
docs/
  app_specification.md  仕様書（単一の情報源）
```

## ライセンス

ポートフォリオとして公開しています。ライセンスは設定していないため、コードの転用・再配布はご遠慮ください。

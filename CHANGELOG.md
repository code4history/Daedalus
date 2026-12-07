# Changelog

このプロジェクトの主な変更を記録します。版数は [Semantic Versioning](https://semver.org/) に従います。
Notable changes to this project are recorded here. Versions follow [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-07

1.0.0-rc.2 と同じ内容の正式版です（版番号のみ変更）。変更点は 1.0.0-rc.2 までの各項を参照してください。

The stable release with the same content as 1.0.0-rc.2 (version number only). See the entries up to 1.0.0-rc.2 for the changes.

## [1.0.0-rc.2] - 2026-12-02

### Changed
- デモに「重ね合わせ」のタブを足した。日本の海岸線を選んだ投影座標系で描き、枠で切り出した範囲を地図の画像として GCP を置き、`fitWorldFile` で当てはめた結果を元の地図に重ねて、6 値を真値と比べる。GCP を動かして地図ごと歪ませることも、点だけずらすこともできる。今までのデモは「残差と F 検定」のタブとして、説明を短くして残した。README に、画素の y の向きの扱い（当てはめには v を上向きにして渡し、y 下向きの world file へは B と E の符号を変えて直す）を書いた。パッケージの中身は変わらない (#15)
- The demo has a new Overlay tab. It draws the Japanese coastline in a chosen projected CRS, cuts out a framed area as a map image to place GCPs on, and overlays the result of `fitWorldFile` on the source map with the six values compared against the true ones. GCPs can be dragged to warp the map, or moved alone to mimic a misplaced point. The previous demo stays as the Residuals and F-test tab, with shorter text. The README now explains the pixel y direction (pass v pointing up to the fit, and flip the signs of B and E for a y-down world file). The package contents are unchanged (#15)

## [1.0.0-rc.1] - 2026-11-26

### Added
- 初版。npm に `@c4h/daedalus` として公開します。主な API は `fitWorldFile`（対応点から相似または affine のワールドファイルを当てはめ、採用の可否・warning・残差を返す）と、その入出力の型（`GcpPair`・`GeoBasis`・`FitOptions`・`FitResult`・`WorldFile` ほか）です。全 export は README の公開 API の節にあります。
- First release, published to npm as `@c4h/daedalus`. The main API is `fitWorldFile` (fits a similarity or affine world file to ground control points and reports whether it can be adopted, with warnings and residuals) and the types of its input and output (`GcpPair`, `GeoBasis`, `FitOptions`, `FitResult`, `WorldFile` and others). Every export is listed in the Public API section of the README.
- `fitWorldFile` は、当てはめた結果が非有限または退化している（線形部の行列式が 0）とき `unusable` を返します。`normalizeEpsilonMeters` は正の有限値だけを受け、それ以外は既定値 100 を使います。
- `fitWorldFile` returns `unusable` when the fitted result is non-finite or degenerate (the linear part has a zero determinant). `normalizeEpsilonMeters` accepts only positive finite values; anything else falls back to the default of 100.
- 対応していないことは README の「[非目標](./README.ja.md#非目標)」にあります。
- What is not supported is listed under "[Non-goals](./README.md#non-goals)" in the README.

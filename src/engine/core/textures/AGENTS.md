# Texture sources

- Rasterize normalized vectors at the drawn quad's device size, including inherited scale. Use `VectorSizing` and the generated texture queue, not `svg.ts`; the native host cannot decode SVG or draw it through Canvas2D.
- Keep the currently drawn vector raster referenced and wanted until the replacement uploads. Vector atlas slots and cache entries follow texture references, not node lifetime alone.

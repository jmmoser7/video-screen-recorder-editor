# Approved sidebar refinement

The user approved the [generated reference](approved-reference.png) with “cool make it like that”. The [frozen measurements and implementation mapping](metrics.json) record the reference coordinates, CSS targets and adaptations.

The production sidebar uses one compact aspect-ratio row and places each monitor preview beside its identifying text. The saved-region list takes the available height between the capture controls and folder action. Hover supplies the reference's blue row tint. Actual saved regions supply the content.

## Verified production states

- [Empty](empty.png)
- [Six saved regions](populated.png)
- [Minimum window height with scrolling](minimum-height.png)

The native Electron captures use isolated fixture data. Measured sidebar width is 240 CSS pixels and saved-region row height is 66 CSS pixels. All six entries fit at 801 pixels of content height. At 561 pixels of content height, the list scrolls and the capture controls and folder action remain visible.

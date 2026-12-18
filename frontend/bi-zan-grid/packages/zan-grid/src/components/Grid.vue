<template>
  <div
    ref="gridRootRef"
    class="zan-grid"
    role="grid"
    :aria-rowcount="virtualRowCount"
    :aria-colcount="renderColumns.length"
    tabindex="0"
    :style="gridStyle"
  >
    <div
      v-if="resolvedToolbarConfig.enabled"
      class="zan-grid-toolbar"
    >
      <div class="zan-grid-toolbar-left">
        <input
          v-model="quickFilterText"
          class="zan-grid-quick-filter"
          type="text"
          placeholder="快速筛选..."
        >
        <div class="zan-grid-find-box">
          <input
            ref="findInputRef"
            v-model="findText"
            class="zan-grid-find-input"
            type="text"
            placeholder="查找..."
            @input="handleFindTextInput"
            @keydown.enter.prevent="findNext()"
          >
          <button type="button" :disabled="findMatches.length === 0" @click="findPrev">↑</button>
          <button type="button" :disabled="findMatches.length === 0" @click="findNext">↓</button>
          <span class="zan-grid-find-count">{{ findStatusText }}</span>
        </div>
      </div>
      <div class="zan-grid-toolbar-right">
        <slot name="toolbar-right" :panel-buttons="toolbarPanelButtons" :export-buttons="toolbarExportButtons">
          <button
            v-if="hasToolbarPanelButton('columns')"
            type="button"
            data-testid="toolbar-toggle-columns"
            @click="toggleSideBar('columns')"
          >
            列
          </button>
          <button
            v-if="hasToolbarPanelButton('filters')"
            type="button"
            data-testid="toolbar-toggle-filters"
            @click="toggleSideBar('filters')"
          >
            筛选
          </button>
          <button
            v-if="hasToolbarPanelButton('groups')"
            type="button"
            data-testid="toolbar-toggle-groups"
            @click="toggleSideBar('groups')"
          >
            分组
          </button>
          <button
            v-if="hasToolbarPanelButton('aggregates')"
            type="button"
            data-testid="toolbar-toggle-aggregates"
            @click="toggleSideBar('aggregates')"
          >
            聚合
          </button>
          <button
            v-if="hasToolbarExportButton('csv')"
            type="button"
            @click="exportCsvInternal()"
          >
            导出 CSV
          </button>
          <button
            v-if="hasToolbarExportButton('excel')"
            type="button"
            @click="exportExcelInternal()"
          >
            导出 Excel
          </button>
        </slot>
      </div>
    </div>

    <div class="zan-grid-content">
      <div class="zan-grid-main">
        <div
          ref="headerViewportRef"
          class="zan-grid-header-viewport"
          :style="headerViewportStyle"
          @scroll="handleHeaderScroll"
        >
          <table :style="tableSizeStyle">
            <colgroup>
              <col
                v-for="item in virtualRenderColumns"
                :key="`header_col_${item.key}`"
                :style="{ width: `${item.width}px` }"
              >
            </colgroup>
            <thead>
              <tr
                v-for="(groupRow, groupRowIndex) in headerGroupRows"
                :key="`header_group_${groupRowIndex}`"
                class="zan-grid-header-group-row"
              >
                <th
                  v-for="groupCell in groupRow"
                  :key="groupCell.key"
                  :colspan="groupCell.colSpan"
                  :style="getHeaderGroupCellStyle(groupCell)"
                  :class="{ 'is-spacer-column': groupCell.isSpacer, 'zan-grid-header-group-cell': true }"
                >
                  <template v-if="!groupCell.isSpacer">
                    {{ groupCell.label }}
                  </template>
                </th>
              </tr>
              <tr role="row">
                <th
                  v-for="item in virtualRenderColumns"
                  :key="item.key"
                  :role="item.column ? 'columnheader' : undefined"
                  :aria-colindex="item.column ? getRenderColumnAriaColIndex(item.column.field) : undefined"
                  :aria-sort="item.column ? getColumnAriaSort(item.column) : undefined"
                  :data-field="item.column ? item.column.field : undefined"
                  :style="getRenderColumnStyle(item, 'headerMain')"
                  :class="{
                    'is-spacer-column': !item.column,
                    'is-selection-column': item.column?.kind === 'selection',
                    'zan-grid-header-main-cell': true
                  }"
                  :draggable="!!item.column"
                  @dragstart="item.column && handleHeaderDragStart(item.column.field, $event)"
                  @dragover.prevent
                  @drop.prevent="item.column && handleHeaderDrop(item.column.field, $event)"
                  @click="item.column && isSortableHeaderColumn(item.column) && toggleSort(item.column.field)"
                  @contextmenu.prevent="item.column && canOpenHeaderActionMenu(item.column) && openHeaderActionMenu(item.column.field, $event)"
                >
                  <template v-if="item.column">
                    <div class="zan-grid-header-main-content">
                      <template v-if="item.column.kind === 'selection'">
                        <input
                          class="zan-grid-selection-checkbox"
                          type="checkbox"
                          :checked="selectionHeaderChecked"
                          :indeterminate="selectionHeaderIndeterminate"
                          aria-label="全选当前结果集"
                          @click.stop
                          @change="toggleVisibleRowSelection(($event.target as HTMLInputElement).checked)"
                        >
                      </template>
                      <template v-else>
                        <span class="zan-grid-header-label">{{ item.column.header || item.column.field }}</span>
                        <span v-if="isSortableHeaderColumn(item.column)" class="zan-grid-sort-indicator">{{ getSortIndicator(item.column.field) }}</span>
                      </template>
                      <button
                        v-if="canOpenHeaderActionMenu(item.column)"
                        class="zan-grid-header-menu-trigger"
                        type="button"
                        @click.stop="openHeaderMenu(item.column.field, $event, 'filter')"
                      >
                        ⋮
                      </button>
                    </div>
                    <div
                      class="zan-grid-col-resizer"
                      @mousedown.stop.prevent="startColumnResize(item.column.field, $event as MouseEvent)"
                      @click.stop
                    />
                  </template>
                </th>
              </tr>
              <tr v-if="headerFiltersVisible">
                <th
                  v-for="item in virtualRenderColumns"
                  :key="`${item.key}_filter`"
                  :data-field="item.column ? item.column.field : undefined"
                  :style="getRenderColumnStyle(item, 'headerFilter')"
                  :class="{
                    'is-spacer-column': !item.column,
                    'is-condition-filter': !!item.column && isConditionFilterColumn(item.column),
                    'is-compact-condition-filter': !!item.column && isConditionFilterColumn(item.column) && item.width < 68,
                    'zan-grid-header-filter-cell': true
                  }"
                >
                  <template v-if="item.column && item.column.filterable !== false && canShowHeaderFilter(item.column)">
                    <div v-if="isConditionFilterColumn(item.column)" class="zan-grid-header-filter-condition">
                      <select
                        :value="getHeaderRowConditionOperatorValue(item.column)"
                        class="zan-grid-side-condition-operator zan-grid-header-filter-operator"
                        @change="handleHeaderRowConditionOperatorChange(item.column, ($event.target as HTMLSelectElement).value)"
                      >
                        <option value="eq">=</option>
                        <option value="gt">&gt;</option>
                        <option value="lt">&lt;</option>
                        <option value="between">区间</option>
                      </select>
                      <input
                        :value="getHeaderRowConditionPrimaryInputValue(item.column)"
                        class="zan-grid-filter-input"
                        data-filter-input="primary"
                        :type="getColumnFilterInputType(item.column)"
                        :placeholder="getHeaderRowConditionInputPlaceholder(item.column, false)"
                        @input="handleHeaderRowConditionPrimaryInput(item.column, ($event.target as HTMLInputElement).value)"
                      >
                      <input
                        v-if="getHeaderRowConditionOperatorValue(item.column) === 'between'"
                        :value="getHeaderRowConditionSecondaryInputValue(item.column)"
                        class="zan-grid-filter-input"
                        data-filter-input="secondary"
                        :type="getColumnFilterInputType(item.column)"
                        :placeholder="getHeaderRowConditionInputPlaceholder(item.column, true)"
                        @input="handleHeaderRowConditionSecondaryInput(item.column, ($event.target as HTMLInputElement).value)"
                      >
                    </div>
                    <input
                      v-else
                      :value="getColumnFilterInputValue(item.column)"
                      class="zan-grid-filter-input"
                      :type="getColumnFilterInputType(item.column)"
                      :placeholder="getColumnFilterPlaceholder(item.column)"
                      @input="handleColumnFilterInput(item.column, ($event.target as HTMLInputElement).value)"
                    >
                  </template>
                </th>
              </tr>
            </thead>
          </table>
        </div>

        <div
          ref="bodyRef"
          class="zan-grid-body"
          :class="{ 'is-resizing': !!columnResizeState, 'is-range-selecting': cellRangeDragActive }"
          @scroll="handleBodyScroll"
          @contextmenu.prevent="handleBodyContextMenu($event)"
        >
          <table :style="tableSizeStyle">
            <colgroup>
              <col
                v-for="item in virtualRenderColumns"
                :key="`body_col_${item.key}`"
                :style="{ width: `${item.width}px` }"
              >
            </colgroup>
            <thead v-if="customPinnedTopRows.length > 0" class="zan-grid-pinned-top-head">
              <tr
                v-for="(pinnedRow, pinnedIndex) in customPinnedTopRows"
                :key="`pinned_top_row_${pinnedIndex}`"
                role="row"
                class="zan-grid-pinned-top-row"
              >
                <td
                  v-for="columnItem in virtualRenderColumns"
                  :key="`pinned_top_${pinnedIndex}_${columnItem.key}`"
                  :role="columnItem.column ? 'gridcell' : undefined"
                  :data-field="columnItem.column ? columnItem.column.field : undefined"
                  :class="{ 'is-spacer-column': !columnItem.column, 'zan-grid-pinned-top-cell': true }"
                  :style="getRenderColumnStyle(columnItem, 'cell')"
                >
                  <template v-if="columnItem.column">
                    <span class="zan-grid-pinned-row-value">{{ formatPinnedRowCell(pinnedRow, columnItem.column) }}</span>
                  </template>
                </td>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(spacerHeight, spacerIndex) in virtualPaddingTopChunks"
                :key="`virtual_top_${spacerIndex}`"
                class="zan-grid-virtual-spacer"
                @mousedown.prevent
              >
                <td :colspan="Math.max(1, virtualRenderColumns.length)" :style="{ height: `${spacerHeight}px` }" />
              </tr>

              <tr
                v-for="item in renderRows"
                :key="item.rowKey"
                role="row"
                :aria-rowindex="item.sourceIndex + 1"
                :aria-selected="isRowVisualSelectionActive(item.row, item.rowId) ? 'true' : undefined"
                :class="{
                  'is-selected': isRowVisualSelectionActive(item.row, item.rowId),
                  'is-context-target': contextMenu.visible && contextMenu.rowId === item.rowId,
                  'is-row-drag-source': rowDragState?.sourceRowId === item.rowId,
                  'is-row-drag-over-before': rowDragState?.targetRowId === item.rowId && rowDragState?.dropPosition === 'before',
                  'is-row-drag-over-after': rowDragState?.targetRowId === item.rowId && rowDragState?.dropPosition === 'after'
                }"
                @click="handleRowClick(item.row, item.sourceIndex, $event)"
                @contextmenu.prevent="openContextMenuForRow(item.row, item.sourceIndex, $event)"
                @dragover="handleRowDragOver(item.row, item.rowId, $event as DragEvent)"
                @drop="handleRowDrop(item.row, item.rowId, $event as DragEvent)"
              >
                <td
                  v-if="isDetailRowData(item.row)"
                  :colspan="Math.max(1, virtualRenderColumns.length)"
                  class="zan-grid-detail-cell"
                  :style="getDetailCellStyle(item.row)"
                >
                  <div class="zan-grid-detail-panel">
                    <template v-if="detailColumns.length > 0">
                      <div class="zan-grid-detail-table" :style="detailTableStyle">
                        <template v-for="column in detailColumns" :key="column.field">
                          <div class="zan-grid-detail-header">{{ column.header || column.field }}</div>
                        </template>
                        <template v-for="column in detailColumns" :key="`value_${column.field}`">
                          <div class="zan-grid-detail-value">{{ getDetailCellValue(item.row, column) }}</div>
                        </template>
                      </div>
                    </template>
                    <template v-else>
                      <pre class="zan-grid-detail-json">{{ getDetailJson(item.row) }}</pre>
                    </template>
                  </div>
                </td>
                <template v-else>
                  <template
                    v-for="columnItem in virtualRenderColumns"
                    :key="`${item.rowKey}_${columnItem.key}`"
                  >
                    <td
                      v-if="!columnItem.column || !isCellSpanHidden(item.rowKey, columnItem.column.field)"
                      :colspan="columnItem.column ? getCellColSpan(item.rowKey, columnItem.column.field) : undefined"
                      :rowspan="columnItem.column ? getCellRowSpan(item.rowKey, columnItem.column.field) : undefined"
                      :role="columnItem.column ? 'gridcell' : undefined"
                      :tabindex="columnItem.column ? getGridCellTabIndex(item.rowId, columnItem.column.field) : undefined"
                      :aria-colindex="columnItem.column ? getRenderColumnAriaColIndex(columnItem.column.field) : undefined"
                      :aria-selected="columnItem.column && (isActiveCell(item.rowId, columnItem.column.field) || isCellInSelectedRange(item.sourceIndex, columnItem.column.field)) ? 'true' : undefined"
                      :data-row-id="columnItem.column ? String(item.rowId) : undefined"
                      :data-source-index="columnItem.column ? String(item.sourceIndex) : undefined"
                      :data-field="columnItem.column ? columnItem.column.field : undefined"
                      @focus="columnItem.column && handleGridCellFocus(item.row, item.rowId, columnItem.column, $event)"
                      :class="{
                        'is-spacer-column': !columnItem.column,
                        'is-selection-cell': columnItem.column && columnItem.column.kind === 'selection',
                        'is-pinned-cell': columnItem.column && !!columnItem.column.pinned,
                        'is-row-number-cell': columnItem.column && columnItem.column.kind === 'rowNumber',
                        'is-find-match': columnItem.column && isFindMatch(item.rowId, columnItem.column.field),
                        'is-active-find-match': columnItem.column && isActiveFindMatch(item.rowId, columnItem.column.field),
                        'is-range-selected': columnItem.column && isCellInSelectedRange(item.sourceIndex, columnItem.column.field),
                        'is-range-anchor': columnItem.column && isCellRangeAnchor(item.sourceIndex, columnItem.column.field),
                        'is-cell-selected': columnItem.column && isActiveCell(item.rowId, columnItem.column.field),
                        'is-editing-cell': columnItem.column && isEditingCell(item.rowId, columnItem.column.field),
                        'is-batch-edited': columnItem.column && isBatchEditedCell(item.rowId, columnItem.column.field),
                        'is-cell-flashing': columnItem.column && isCellFlashing(item.rowId, columnItem.column.field)
                      }"
                      :style="getRenderColumnStyle(columnItem, 'cell')"
                  @mousedown.left.stop="
                    columnItem.column &&
                    (
                      columnItem.column.kind === 'rowNumber'
                        ? beginRowNumberSelection(item.row, item.rowId, item.sourceIndex, $event as MouseEvent)
                        : beginCellRangeSelection(item.row, item.sourceIndex, columnItem.column.field, $event as MouseEvent)
                    )
                  "
                  @mouseenter="
                    columnItem.column &&
                    (
                      columnItem.column.kind === 'rowNumber'
                        ? extendRowNumberSelection(item.sourceIndex)
                        : extendCellRangeSelection(item.sourceIndex, columnItem.column.field)
                    )
                  "
                  @click.stop="
                    columnItem.column &&
                    (
                      columnItem.column.kind === 'rowNumber'
                        ? handleRowNumberCellClick(item.row, item.rowId, item.sourceIndex, $event as MouseEvent)
                        : handleCellClick(item.row, item.rowId, item.sourceIndex, columnItem.column, $event as MouseEvent)
                    )
                  "
                  @dblclick="columnItem.column && columnItem.column.kind !== 'rowNumber' && startCellEdit(item.rowId, columnItem.column.field)"
                  @contextmenu.prevent.stop="
                    columnItem.column &&
                    (
                      columnItem.column.kind === 'rowNumber'
                        ? openContextMenuForRow(item.row, item.sourceIndex, $event)
                        : openContextMenuForCell(item.row, item.sourceIndex, columnItem.column.field, $event)
                    )
                  "
                >
                  <div v-if="columnItem.column" class="zan-grid-cell-inner">
                    <template v-if="columnItem.column.kind === 'selection'">
                      <input
                        v-if="shouldRenderSelectionCheckbox(item.row)"
                        class="zan-grid-selection-checkbox"
                        type="checkbox"
                        :checked="isRowSelectionChecked(item.row, item.rowId)"
                        :indeterminate="isGroupRowData(item.row) ? isGroupRowSelectionIndeterminate(item.row) : false"
                        :aria-label="isGroupRowData(item.row) ? '选择当前分组' : '选择当前行'"
                        @click.stop
                        @change="toggleRowSelection(item.row, item.rowId, item.sourceIndex, ($event.target as HTMLInputElement).checked)"
                      >
                    </template>
                    <template v-else-if="columnItem.column.kind === 'groupTree' && isGroupRowData(item.row)">
                      <button
                        class="zan-grid-tree-toggle"
                        type="button"
                        :style="getGroupTreeButtonStyle(item.row)"
                        :aria-expanded="!isGroupRowCollapsed(item.row)"
                        :aria-label="isGroupRowCollapsed(item.row) ? '展开分组' : '收起分组'"
                        @click.stop="toggleGroupRow(item.row)"
                      >
                        <svg
                          class="zan-grid-tree-toggle-icon"
                          viewBox="0 0 12 12"
                          aria-hidden="true"
                        >
                          <path
                            d="M4 2.5L8 6L4 9.5"
                            fill="none"
                            stroke="currentColor"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            stroke-width="1.6"
                          />
                        </svg>
                        <span class="zan-grid-cell-content zan-grid-tree-toggle-label">{{ getGroupTreeLabel(item.row, columnItem.column) }}</span>
                      </button>
                    </template>
                    <template v-else-if="columnItem.column.kind === 'treeToggle'">
                      <button
                        v-if="canRenderTreeToggle(item.row)"
                        class="zan-grid-tree-toggle zan-grid-structure-toggle"
                        type="button"
                        :style="getTreeToggleButtonStyle(item.row)"
                        :aria-expanded="isTreeRowExpanded(item.row, item.sourceIndex)"
                        :aria-label="isTreeRowExpanded(item.row, item.sourceIndex) ? '收起节点' : '展开节点'"
                        data-testid="tree-data-toggle"
                        @click.stop="toggleTreeRowByData(item.row, item.sourceIndex)"
                      >
                        <svg
                          class="zan-grid-tree-toggle-icon"
                          viewBox="0 0 12 12"
                          aria-hidden="true"
                        >
                          <path
                            d="M4 2.5L8 6L4 9.5"
                            fill="none"
                            stroke="currentColor"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            stroke-width="1.6"
                          />
                        </svg>
                      </button>
                    </template>
                    <template v-else-if="columnItem.column.kind === 'detailToggle'">
                      <button
                        v-if="canRenderDetailToggle(item.row)"
                        class="zan-grid-tree-toggle zan-grid-structure-toggle"
                        type="button"
                        :aria-expanded="isDetailExpanded(item.row, item.sourceIndex)"
                        :aria-label="isDetailExpanded(item.row, item.sourceIndex) ? '收起明细' : '展开明细'"
                        data-testid="master-detail-toggle"
                        @click.stop="toggleDetailRowByData(item.row, item.sourceIndex)"
                      >
                        <svg
                          class="zan-grid-tree-toggle-icon"
                          viewBox="0 0 12 12"
                          aria-hidden="true"
                        >
                          <path
                            d="M4 2.5L8 6L4 9.5"
                            fill="none"
                            stroke="currentColor"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            stroke-width="1.6"
                          />
                        </svg>
                      </button>
                    </template>
                    <template v-else-if="columnItem.column.kind === 'rowNumber'">
                      <div class="zan-grid-row-number-content">
                        <button
                          v-if="canRenderRowDragHandle(item.row)"
                          class="zan-grid-row-drag-handle"
                          type="button"
                          aria-label="拖拽排序当前行"
                          data-testid="row-drag-handle"
                          @mousedown.stop.prevent="beginPointerRowDrag(item.row, item.rowId, $event as MouseEvent)"
                          @click.stop
                        >
                          <span class="zan-grid-row-drag-handle-bars" aria-hidden="true">
                            <span />
                            <span />
                            <span />
                          </span>
                        </button>
                        <span class="zan-grid-cell-content">
                          {{ getCellDisplayContent(item.row, item.rowId, item.dataIndex, columnItem.column) }}
                        </span>
                      </div>
                    </template>
                    <template v-if="isEditingCell(item.rowId, columnItem.column.field) && columnItem.column.editable !== false">
                      <component
                        v-if="columnItem.column.cellEditor"
                        :is="columnItem.column.cellEditor"
                        class="zan-grid-cell-editor-host"
                        v-bind="buildCellEditorProps(item.row, item.rowId, item.sourceIndex, columnItem.column)"
                      />
                      <input
                        v-else
                        class="zan-grid-cell-editor"
                        :value="getEditorInputValue(item.row, columnItem.column, item.rowId)"
                        @keydown.enter="commitCellEdit(item.rowId, columnItem.column.field, ($event.target as HTMLInputElement).value, columnItem.column)"
                        @keydown.esc.prevent="cancelCellEdit(true)"
                        @blur="handleCellEditorBlur(item.rowId, columnItem.column.field, ($event.target as HTMLInputElement).value, columnItem.column)"
                      >
                    </template>
                    <template v-else-if="columnItem.column.kind !== 'selection' && columnItem.column.kind !== 'rowNumber' && !(columnItem.column.kind === 'groupTree' && isGroupRowData(item.row))">
                      <component
                        v-if="columnItem.column.cellRenderer && shouldRenderCellRendererForRow(item.row, item.sourceIndex, columnItem.column)"
                        :is="columnItem.column.cellRenderer"
                        v-bind="buildCellRendererProps(item.row, item.rowId, item.sourceIndex, columnItem.column)"
                      />
                      <SparklineCell
                        v-else-if="shouldRenderSparklineCell(item.row, columnItem.column)"
                        :value="item.row?.[columnItem.column.field]"
                        :options="columnItem.column.sparkline"
                      />
                      <ConditionalFormatCell
                        v-else-if="shouldRenderConditionalFormatCell(item.row, columnItem.column, true)"
                        :display-text="getCellDisplayContent(item.row, item.rowId, item.dataIndex, columnItem.column)"
                        :numeric-value="getConditionalFormatNumericValue(item.row, columnItem.column)"
                        :format="resolveConditionalFormat(columnItem.column, item.row, true)"
                        :stats="getConditionalFormatStats(columnItem.column, item.row)"
                        :suppress-background="shouldSuppressConditionalFormatBackground(item.row, item.rowId, item.sourceIndex, columnItem.column)"
                      />
                      <span
                        v-else
                        class="zan-grid-cell-content"
                      >
                        {{ getCellDisplayContent(item.row, item.rowId, item.dataIndex, columnItem.column) }}
                      </span>
                    </template>
                  </div>
                  <div
                    v-if="columnItem.column && isCellRangeHandle(item.sourceIndex, columnItem.column.field)"
                    class="zan-grid-fill-handle"
                    @mousedown.stop.prevent="beginFillHandleDrag(item.sourceIndex, columnItem.column.field, $event as MouseEvent)"
                  />
                    </td>
                  </template>
                </template>
              </tr>

              <tr
                v-for="(spacerHeight, spacerIndex) in virtualPaddingBottomChunks"
                :key="`virtual_bottom_${spacerIndex}`"
                class="zan-grid-virtual-spacer"
                @mousedown.prevent
              >
                <td :colspan="Math.max(1, virtualRenderColumns.length)" :style="{ height: `${spacerHeight}px` }" />
              </tr>

              <tr v-if="props.rowModelType !== 'server' && pagedRows.length === 0">
                <td
                  :colspan="Math.max(1, virtualRenderColumns.length)"
                  class="zan-grid-empty"
                  @contextmenu.prevent="openContextMenuForEmpty($event)"
                >
                  暂无数据
                </td>
              </tr>
            </tbody>

            <tfoot v-if="showPinnedBottomTotals || customPinnedBottomRows.length > 0">
              <tr
                v-for="(pinnedRow, pinnedIndex) in customPinnedBottomRows"
                :key="`pinned_bottom_custom_${pinnedIndex}`"
                role="row"
                class="zan-grid-pinned-bottom-row zan-grid-pinned-bottom-custom-row"
              >
                <td
                  v-for="columnItem in virtualRenderColumns"
                  :key="`pinned_bottom_custom_${pinnedIndex}_${columnItem.key}`"
                  :role="columnItem.column ? 'gridcell' : undefined"
                  :data-field="columnItem.column ? columnItem.column.field : undefined"
                  :class="{ 'is-spacer-column': !columnItem.column, 'zan-grid-pinned-bottom-cell': true }"
                  :style="getRenderColumnStyle(columnItem, 'footer')"
                >
                  <template v-if="columnItem.column">
                    <span class="zan-grid-pinned-bottom-value">{{ formatPinnedRowCell(pinnedRow, columnItem.column) }}</span>
                  </template>
                </td>
              </tr>
              <tr v-if="showPinnedBottomTotals" role="row" class="zan-grid-pinned-bottom-row">
                <td
                  v-for="columnItem in virtualRenderColumns"
                  :key="`pinned_bottom_${columnItem.key}`"
                  :data-field="columnItem.column ? columnItem.column.field : undefined"
                  :class="{ 'is-spacer-column': !columnItem.column, 'zan-grid-pinned-bottom-cell': true }"
                  :style="getRenderColumnStyle(columnItem, 'footer')"
                >
                  <template v-if="columnItem.column">
                    <span
                      class="zan-grid-pinned-bottom-value"
                      :title="getPinnedBottomCellTooltip(columnItem.column)"
                    >
                      {{ getPinnedBottomCellText(columnItem.column) }}
                    </span>
                  </template>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <GridPaginationBar
          :enabled="pagination.enabled"
          :total-rows="paginationTotalRows"
          :current-page="currentPage"
          :total-pages="totalPages"
          :page-items="paginationPageItems"
          :page-size="pageSize"
          :page-size-options="pagination.pageSizeOptions"
          @update:current-page="setCurrentPage"
          @update:page-size="setPageSize"
        />

        <GridStatusBar
          :visible="statusBarVisible"
          :is-server-mode="props.rowModelType === 'server'"
          :show-row-count="isStatusPanelVisible('rowCount')"
          :show-page="isStatusPanelVisible('page') && pagination.enabled && props.rowModelType !== 'server'"
          :show-selected-rows="isStatusPanelVisible('selectedRows')"
          :show-numeric-summary="isStatusPanelVisible('numericSummary')"
          :total-rows="statusTotalRows"
          :displayed-rows="statusDisplayedRows"
          :loaded-rows="statusLoadedRows"
          :page-rows="statusPageRows"
          :selected-rows="statusSelectedRows"
          :selected-range-status="selectedRangeStatus"
          :server-aggregation-hint="serverAggregationHint"
          :sort-status-text="sortStatusText"
          :summary-approximate="statusSummaryApproximate"
          :summary-scan-rows="statusSummaryScanRows"
          :numeric-summaries="statusNumericSummaries"
        />
      </div>

      <aside v-if="resolvedSideBarConfig.enabled && sideBarVisible" class="zan-grid-sidebar">
        <div class="zan-grid-sidebar-header">
          <strong>{{ sidePanelTitle }}</strong>
          <button type="button" @click="sideBarVisible = false">✕</button>
        </div>

        <div v-if="activeSidePanel === 'columns'" class="zan-grid-sidebar-content">
          <div class="zan-grid-sidebar-actions">
            <button type="button" @click="showAllColumns">全部显示</button>
            <button type="button" @click="resetColumnState">重置</button>
          </div>
          <div
            v-for="column in localColumns"
            :key="`side_col_${column.field}`"
            class="zan-grid-side-item zan-grid-side-column-item"
            draggable="true"
            @dragstart="handlePanelColumnDragStart(column.field, $event)"
            @dragover.prevent
            @drop.prevent="handlePanelColumnDrop(column.field, $event)"
          >
            <input
              type="checkbox"
              :checked="!column.hide"
              @change="setColumnHidden(column.field, !($event.target as HTMLInputElement).checked)"
            >
            <span>{{ column.header || column.field }}</span>
            <select
              class="zan-grid-side-select"
              :value="column.pinned || ''"
              @change="setColumnPinned(column.field, ($event.target as HTMLSelectElement).value)"
            >
              <option value="">不固定</option>
              <option value="left">左固定</option>
              <option value="right">右固定</option>
            </select>
          </div>
        </div>

        <div v-else-if="activeSidePanel === 'groups'" class="zan-grid-sidebar-content">
          <div v-if="!canUseClientGrouping" class="zan-grid-side-empty">{{ groupingUnavailableText }}</div>
          <template v-else>
            <div class="zan-grid-sidebar-actions">
              <button type="button" :disabled="rowGroupFields.length === 0" @click="clearGroupFields">清空分组</button>
            </div>
            <div v-if="rowGroupFields.length > 0" class="zan-grid-side-section">
              <strong>分组顺序</strong>
              <div
                v-for="field in rowGroupFields"
                :key="`group_active_${field}`"
                class="zan-grid-side-item zan-grid-side-column-item"
                draggable="true"
                @dragstart="handlePanelGroupDragStart(field, $event)"
                @dragover.prevent
                @drop.prevent="handlePanelGroupDrop(field, $event)"
              >
                <span>{{ getColumnLabel(field) }}</span>
                <button type="button" @click="moveGroupField(field, -1)">上移</button>
                <button type="button" @click="moveGroupField(field, 1)">下移</button>
                <button type="button" @click="removeGroupField(field)">取消</button>
              </div>
            </div>
            <div class="zan-grid-side-section">
              <strong>可分组列</strong>
              <label v-for="column in localColumns" :key="`side_group_${column.field}`" class="zan-grid-side-item">
                <input
                  type="checkbox"
                  :checked="rowGroupFields.includes(column.field)"
                  @change="toggleGroupField(column.field)"
                >
                <span>{{ column.header || column.field }}</span>
              </label>
            </div>
            <div class="zan-grid-side-section">
              <div class="zan-grid-sidebar-actions">
                <strong>透视列 (Pivot)</strong>
                <button type="button" :disabled="pivotFields.length === 0" @click="clearPivotFields">清空透视</button>
              </div>
              <label v-for="column in localColumns" :key="`side_pivot_${column.field}`" class="zan-grid-side-item">
                <input
                  type="checkbox"
                  :checked="pivotFields.includes(column.field)"
                  @change="togglePivotField(column.field)"
                >
                <span>{{ column.header || column.field }}</span>
              </label>
            </div>
          </template>
        </div>

        <div v-else-if="activeSidePanel === 'aggregates'" class="zan-grid-sidebar-content">
          <div class="zan-grid-sidebar-actions">
            <button type="button" @click="clearAggregateFields">清空聚合</button>
          </div>
          <div v-if="props.rowModelType === 'server'" class="zan-grid-side-empty">服务端模式仅配置页脚聚合；分组聚合不会启用。</div>
          <div
            v-for="column in localColumns"
            :key="`side_agg_${column.field}`"
            class="zan-grid-side-aggregate-item"
          >
            <div class="zan-grid-side-aggregate-header">
              <span>{{ column.header || column.field }}</span>
              <small>{{ getAggregateOptionHint(column) }}</small>
            </div>
            <select
              class="zan-grid-side-select"
              :value="column.aggFunc || ''"
              @change="setColumnAggFunc(column.field, ($event.target as HTMLSelectElement).value)"
            >
              <option
                v-for="option in getColumnAggregateOptions(column)"
                :key="`${column.field}_${option.value || 'none'}`"
                :value="option.value"
              >
                {{ option.label }}
              </option>
            </select>
            <input
              v-if="column.aggFunc === 'custom'"
              :ref="(element) => setAggregateFormulaInputRef(column.field, normalizeAggregateFormulaInputElement(element))"
              class="zan-grid-filter-input"
              type="text"
              :value="column.aggFormula || ''"
              placeholder="例如 (score+total)/count"
              @click="captureAggregateFormulaSelection(column.field, $event.target as HTMLInputElement)"
              @keyup="captureAggregateFormulaSelection(column.field, $event.target as HTMLInputElement)"
              @select="captureAggregateFormulaSelection(column.field, $event.target as HTMLInputElement)"
              @input="setColumnAggFormula(column.field, ($event.target as HTMLInputElement).value)"
            >
            <div v-if="column.aggFunc === 'custom'" class="zan-grid-aggregate-formula-help">
              <small>引用格式：直接使用字段名，例如 `(score+total)/count`</small>
              <div class="zan-grid-aggregate-current-column">
                <span class="zan-grid-aggregate-current-label">当前列</span>
                <div class="zan-grid-aggregate-current-card">
                  <span class="zan-grid-aggregate-current-name">{{ getColumnDisplayLabel(column) }}</span>
                  <code class="zan-grid-aggregate-current-field">{{ column.field }}</code>
                </div>
              </div>
              <div class="zan-grid-aggregate-variable-list">
                <span class="zan-grid-aggregate-variable-label">可引用变量</span>
                <select
                  v-if="getAggregateFormulaVariableItems(column).length > 0"
                  class="zan-grid-aggregate-variable-select"
                  :data-testid="`aggregate-formula-select-${column.field}`"
                  @change="handleAggregateVariableSelect(column.field, $event.target as HTMLSelectElement)"
                >
                  <option value="">选择变量插入公式</option>
                  <option
                    v-for="item in getAggregateFormulaVariableItems(column)"
                    :key="`side_agg_var_${column.field}_${item.field}`"
                    :value="item.field"
                  >
                    {{ item.label }}
                  </option>
                </select>
                <span v-else class="zan-grid-aggregate-variable-empty">
                  暂无，可先给其他列配置聚合
                </span>
              </div>
              <div class="zan-grid-aggregate-quick-list">
                <span class="zan-grid-aggregate-quick-label">快捷插入</span>
                <div>
                  <button
                    v-for="item in aggregateFormulaQuickInsertItems"
                    :key="`side_agg_quick_${column.field}_${item.key}`"
                    type="button"
                    class="zan-grid-aggregate-quick-token"
                    :data-testid="`aggregate-formula-quick-token-${column.field}-${item.key}`"
                    @mousedown.prevent
                    @click="insertAggregateFormulaToken(column.field, item.token)"
                  >
                    {{ item.token }}
                  </button>
                </div>
              </div>
              <div
                class="zan-grid-aggregate-preview"
                :class="{ 'is-error': getAggregateFormulaPreviewState(column.field).status === 'error' }"
              >
                <span class="zan-grid-aggregate-preview-label">公式预览</span>
                <strong class="zan-grid-aggregate-preview-value">{{ getAggregateFormulaPreviewState(column.field).text }}</strong>
              </div>
            </div>
            <small v-if="column.aggFunc === 'custom'" :class="{ 'is-error': !!getAggregateFormulaError(column) }">
              {{ getAggregateFormulaError(column) || '仅支持已配置聚合结果字段、数字与 +-*/()' }}
            </small>
          </div>
        </div>

        <div v-else class="zan-grid-sidebar-content">
          <div class="zan-grid-side-section">
            <strong>高级筛选</strong>
            <small class="zan-grid-side-empty">{{ advancedFilterActiveSummary }}</small>
            <div
              v-if="advancedFilterModel && advancedFilterModel.conditions.length > 0"
              class="zan-grid-advanced-filter-rules"
            >
              <div
                v-for="(node, ruleIndex) in advancedFilterModel.conditions"
                :key="`advanced_filter_rule_${ruleIndex}`"
                class="zan-grid-advanced-filter-rule-chip"
              >
                <span class="zan-grid-advanced-filter-rule-text">{{ formatAdvancedFilterNodeLabel(node) }}</span>
                <button
                  type="button"
                  class="zan-grid-advanced-filter-rule-remove"
                  aria-label="删除条件"
                  @click="removeAdvancedFilterCondition(ruleIndex)"
                >
                  ×
                </button>
              </div>
            </div>
            <div class="zan-grid-advanced-filter-form">
              <select v-model="advancedFilterDraft.relation" class="zan-grid-side-select">
                <option value="and">AND</option>
                <option value="or">OR</option>
              </select>
              <select v-model="advancedFilterDraft.field" class="zan-grid-side-select">
                <option value="" disabled>选择列</option>
                <option
                  v-for="column in advancedFilterAvailableColumns"
                  :key="`advanced_filter_column_${column.field}`"
                  :value="column.field"
                >
                  {{ getColumnDisplayLabel(column) }}
                </option>
              </select>
              <select v-model="advancedFilterDraft.operator" class="zan-grid-side-select">
                <option
                  v-for="option in advancedFilterOperatorOptions"
                  :key="option.value"
                  :value="option.value"
                >
                  {{ option.label }}
                </option>
              </select>
              <input
                v-if="advancedFilterDraft.operator !== 'blank' && advancedFilterDraft.operator !== 'notBlank'"
                v-model="advancedFilterDraft.value"
                class="zan-grid-filter-input"
                type="text"
                placeholder="值"
                @keydown.enter.prevent="applyAdvancedFilterDraft"
              >
              <input
                v-if="advancedFilterDraft.operator === 'between'"
                v-model="advancedFilterDraft.valueTo"
                class="zan-grid-filter-input"
                type="text"
                placeholder="结束值"
                @keydown.enter.prevent="applyAdvancedFilterDraft"
              >
              <div class="zan-grid-sidebar-actions zan-grid-sidebar-actions-even">
                <button type="button" @click="applyAdvancedFilterDraft">添加条件</button>
                <button type="button" :disabled="!advancedFilterModel" @click="clearAdvancedFilter">清空高级</button>
                <button type="button" @click="clearAllFilters">清空筛选</button>
              </div>
            </div>
          </div>
          <label v-for="column in localColumns" :key="`side_filter_${column.field}`" class="zan-grid-side-item">
            <span>{{ getColumnDisplayLabel(column) }}</span>
            <template v-if="column.filterable !== false">
              <div v-if="isConditionFilterColumn(column)" class="zan-grid-side-filter-condition">
                <select
                  :value="getSideBarConditionOperatorValue(column)"
                  class="zan-grid-side-condition-operator"
                  @change="handleSideBarConditionOperatorChange(column, ($event.target as HTMLSelectElement).value)"
                >
                  <option value="eq">=</option>
                  <option value="gt">&gt;</option>
                  <option value="lt">&lt;</option>
                  <option value="between">区间</option>
                </select>
                <input
                  :value="getSideBarConditionPrimaryInputValue(column)"
                  class="zan-grid-filter-input"
                  data-filter-input="primary"
                  :type="getColumnFilterInputType(column)"
                  :placeholder="getSideBarConditionInputPlaceholder(column, false)"
                  @input="handleSideBarConditionPrimaryInput(column, ($event.target as HTMLInputElement).value)"
                >
                <input
                  v-if="getSideBarConditionOperatorValue(column) === 'between'"
                  :value="getSideBarConditionSecondaryInputValue(column)"
                  class="zan-grid-filter-input"
                  data-filter-input="secondary"
                  :type="getColumnFilterInputType(column)"
                  :placeholder="getSideBarConditionInputPlaceholder(column, true)"
                  @input="handleSideBarConditionSecondaryInput(column, ($event.target as HTMLInputElement).value)"
                >
              </div>
              <input
                v-else
                :value="getColumnFilterInputValue(column)"
                class="zan-grid-filter-input"
                :type="getColumnFilterInputType(column)"
                :placeholder="getColumnFilterPlaceholder(column)"
                @input="handleColumnFilterInput(column, ($event.target as HTMLInputElement).value)"
              >
            </template>
          </label>
        </div>
      </aside>
    </div>

    <div
      v-if="headerMenu.visible"
      ref="headerMenuRef"
      class="zan-grid-header-menu"
      :style="headerMenuStyle"
      @click.stop
    >
      <div class="zan-grid-header-menu-title">{{ currentHeaderMenuColumn?.header || currentHeaderMenuColumn?.field || '列' }}</div>

      <div class="zan-grid-header-menu-tabs" role="tablist" aria-label="表头菜单选项卡">
        <button
          v-if="showHeaderMenuFilterTab"
          type="button"
          class="zan-grid-header-menu-tab"
          :class="{ 'is-active': headerMenuActiveTab === 'filter' }"
          data-testid="header-menu-tab-filter"
          @click="headerMenuActiveTab = 'filter'"
        >
          筛选
        </button>
        <button
          v-if="showHeaderMenuAggregateTab"
          type="button"
          class="zan-grid-header-menu-tab"
          :class="{ 'is-active': headerMenuActiveTab === 'aggregate' }"
          data-testid="header-menu-tab-aggregate"
          @click="headerMenuActiveTab = 'aggregate'"
        >
          聚合
        </button>
        <button
          v-if="showHeaderMenuActionsTab"
          type="button"
          class="zan-grid-header-menu-tab"
          :class="{ 'is-active': headerMenuActiveTab === 'actions' }"
          data-testid="header-menu-tab-actions"
          @click="headerMenuActiveTab = 'actions'"
        >
          操作
        </button>
      </div>

      <div v-if="headerMenuActiveTab === 'filter'" class="zan-grid-header-menu-tab-panel">
        <div v-if="showHeaderMenuFilterSubTabs" class="zan-grid-header-menu-subtabs" role="tablist" aria-label="筛选选项卡">
          <button
            type="button"
            class="zan-grid-header-menu-subtab"
            :class="{ 'is-active': headerMenuFilterSubTab === 'set' }"
            data-testid="header-menu-subtab-set"
            @click="headerMenuFilterSubTab = 'set'"
          >
            集合筛选
          </button>
          <button
            type="button"
            class="zan-grid-header-menu-subtab"
            :class="{ 'is-active': headerMenuFilterSubTab === 'condition' }"
            data-testid="header-menu-subtab-condition"
            @click="headerMenuFilterSubTab = 'condition'"
          >
            条件筛选
          </button>
        </div>

        <div
          v-if="currentHeaderMenuColumn && currentHeaderMenuColumn.filterable !== false && headerMenuFilterSubTab === 'condition'"
          class="zan-grid-header-menu-section"
        >
          <label>条件筛选</label>
          <template v-if="isHeaderMenuConditionFilterColumn">
            <div class="zan-grid-header-menu-condition-row">
              <select
                v-model="headerMenuConditionOperator"
                class="zan-grid-header-menu-condition-operator"
              >
                <option value="eq">=</option>
                <option value="gt">&gt;</option>
                <option value="lt">&lt;</option>
                <option value="between">区间</option>
              </select>
              <input
                :value="headerMenuFilterInput"
                class="zan-grid-filter-input"
                :type="getColumnFilterInputType(currentHeaderMenuColumn)"
                :placeholder="getHeaderMenuConditionInputPlaceholder(currentHeaderMenuColumn, false)"
                @input="headerMenuFilterInput = ($event.target as HTMLInputElement).value"
                @keydown.enter.prevent="applyHeaderMenuFilterInput"
              >
              <input
                v-if="headerMenuConditionOperator === 'between'"
                :value="headerMenuFilterInputSecondary"
                class="zan-grid-filter-input"
                :type="getColumnFilterInputType(currentHeaderMenuColumn)"
                :placeholder="getHeaderMenuConditionInputPlaceholder(currentHeaderMenuColumn, true)"
                @input="headerMenuFilterInputSecondary = ($event.target as HTMLInputElement).value"
                @keydown.enter.prevent="applyHeaderMenuFilterInput"
              >
            </div>
            <div
              v-if="currentHeaderMenuColumn?.type === 'number'"
              class="zan-grid-header-menu-number-range"
              :class="{ 'is-disabled': !headerMenuNumberRange }"
            >
              <div class="zan-grid-header-menu-number-range-meta">
                <span>当前范围</span>
                <span>{{ getHeaderMenuNumberRangeText() }}</span>
              </div>
              <div class="zan-grid-header-menu-number-range-sliders">
                <input
                  type="range"
                  :min="headerMenuNumberRange?.min ?? 0"
                  :max="headerMenuNumberRange?.max ?? 0"
                  :step="headerMenuNumberRangeStep"
                  :value="headerMenuNumberRangeFromValue"
                  :disabled="!headerMenuNumberRange"
                  @input="handleHeaderMenuNumberRangeInput('from', ($event.target as HTMLInputElement).value)"
                >
                <input
                  type="range"
                  :min="headerMenuNumberRange?.min ?? 0"
                  :max="headerMenuNumberRange?.max ?? 0"
                  :step="headerMenuNumberRangeStep"
                  :value="headerMenuNumberRangeToValue"
                  :disabled="!headerMenuNumberRange"
                  @input="handleHeaderMenuNumberRangeInput('to', ($event.target as HTMLInputElement).value)"
                >
              </div>
            </div>
          </template>
          <template v-else>
            <div class="zan-grid-header-menu-text-relation-row">
              <label>关系</label>
              <select
                :value="headerMenuTextConditionRelation"
                class="zan-grid-header-menu-condition-operator"
                @change="headerMenuTextConditionRelation = ($event.target as HTMLSelectElement).value === 'or' ? 'or' : 'and'"
              >
                <option value="and">AND</option>
                <option value="or">OR</option>
              </select>
            </div>
            <div class="zan-grid-header-menu-text-condition-row">
              <label>匹配方式</label>
              <select
                :value="headerMenuTextConditionMode"
                class="zan-grid-header-menu-condition-operator"
                @change="setHeaderMenuTextConditionMode(($event.target as HTMLSelectElement).value)"
              >
                <option value="fuzzy">模糊匹配</option>
                <option value="exact">精准匹配</option>
              </select>
            </div>
            <textarea
              :value="headerMenuTextConditionInput"
              class="zan-grid-filter-input zan-grid-header-menu-textarea"
              :placeholder="getHeaderMenuTextConditionPlaceholder(currentHeaderMenuColumn)"
              rows="6"
              data-testid="header-text-condition-textarea"
              @input="setHeaderMenuTextConditionInput(($event.target as HTMLTextAreaElement).value)"
            />
          </template>
          <div class="zan-grid-header-menu-inline-actions">
            <button type="button" data-testid="header-filter-apply" @click="applyHeaderMenuFilterInput">应用筛选</button>
            <button type="button" @click="clearHeaderMenuFilter">清空筛选</button>
          </div>
        </div>

        <div
          v-if="showHeaderMenuSetFilter && headerMenuFilterSubTab === 'set'"
          class="zan-grid-header-menu-section"
          data-testid="header-set-filter-section"
        >
          <label>集合筛选</label>
          <div v-if="showHeaderMenuSetFilterSourceSwitch" class="zan-grid-header-menu-set-source" data-testid="header-set-filter-source">
            <span>来源</span>
            <label class="zan-grid-header-menu-set-option">
              <input
                type="radio"
                data-testid="header-set-source-loaded"
                aria-label="已加载"
                :checked="headerMenuSetFilterSource === 'loaded'"
                @change="setHeaderMenuSetFilterSource('loaded')"
              >
              <span>已加载</span>
            </label>
            <label class="zan-grid-header-menu-set-option">
              <input
                type="radio"
                data-testid="header-set-source-full"
                aria-label="全量"
                :checked="headerMenuSetFilterSource === 'full'"
                @change="setHeaderMenuSetFilterSource('full')"
              >
              <span>全量</span>
            </label>
          </div>
          <input
            v-model="headerMenuSetFilterSearch"
            data-testid="header-set-mini-filter"
            class="zan-grid-filter-input"
            type="text"
            placeholder="迷你筛选"
          >
          <label class="zan-grid-header-menu-set-option">
            <input
              type="checkbox"
              data-testid="header-set-select-visible"
              :checked="headerMenuSetFilterAllChecked"
              @change="toggleHeaderMenuSetFilterAll(($event.target as HTMLInputElement).checked)"
            >
            <span>勾选可见项</span>
          </label>
          <button type="button" class="zan-grid-header-menu-set-invert" @click="invertHeaderMenuSetFilterVisible">反选可见项</button>
          <div class="zan-grid-header-menu-set-list" data-testid="header-set-filter-list">
            <label v-for="option in headerMenuVisibleSetFilterOptions" :key="option.value" class="zan-grid-header-menu-set-option">
              <input
                type="checkbox"
                :checked="headerMenuSetFilterSelection.has(option.value)"
                @change="toggleHeaderMenuSetFilterValue(option.value, ($event.target as HTMLInputElement).checked)"
              >
              <span class="zan-grid-header-menu-set-option-label">{{ formatSetFilterOptionLabel(option.value) }}</span>
              <span class="zan-grid-header-menu-set-option-count">{{ option.count }}</span>
            </label>
            <div v-if="headerMenuVisibleSetFilterOptions.length === 0" class="zan-grid-header-menu-set-empty">无可选值</div>
          </div>
          <small class="zan-grid-header-menu-set-empty">
            已选 {{ headerMenuSetFilterSelectionCount }} | 可见 {{ headerMenuVisibleSetFilterOptions.length }} / {{ headerMenuSetFilterOptions.length }}
          </small>
          <small
            v-if="headerMenuSetFilterSource === 'full' && headerMenuServerFullSetFilterLoading"
            class="zan-grid-header-menu-set-empty"
          >
            正在加载全量值...
          </small>
          <div class="zan-grid-header-menu-inline-actions">
            <button type="button" data-testid="header-set-apply" @click="applyHeaderMenuSetFilter">应用集合</button>
            <button type="button" @click="clearHeaderMenuSetFilter">清空集合</button>
          </div>
        </div>
      </div>

      <div v-if="headerMenuActiveTab === 'aggregate'" class="zan-grid-header-menu-tab-panel">
        <div v-if="currentHeaderMenuColumn" class="zan-grid-header-menu-section">
          <label>聚合方式</label>
          <small class="zan-grid-aggregate-option-hint">{{ getAggregateOptionHint(currentHeaderMenuColumn) }}</small>
          <select
            class="zan-grid-header-menu-select"
            :value="currentHeaderMenuColumn.aggFunc || ''"
            @change="applyHeaderMenuAggFunc(($event.target as HTMLSelectElement).value)"
          >
            <option
              v-for="option in headerMenuAggregateOptions"
              :key="option.value || 'none'"
              :value="option.value"
            >
              {{ option.label }}
            </option>
          </select>
          <input
            v-if="currentHeaderMenuColumn.aggFunc === 'custom'"
            :ref="(element) => setAggregateFormulaInputRef(currentHeaderMenuColumn?.field || '', normalizeAggregateFormulaInputElement(element))"
            class="zan-grid-filter-input"
            type="text"
            :value="currentHeaderMenuColumn.aggFormula || ''"
            placeholder="例如 (score+total)/count"
            @click="captureAggregateFormulaSelection(currentHeaderMenuColumn.field, $event.target as HTMLInputElement)"
            @keyup="captureAggregateFormulaSelection(currentHeaderMenuColumn.field, $event.target as HTMLInputElement)"
            @select="captureAggregateFormulaSelection(currentHeaderMenuColumn.field, $event.target as HTMLInputElement)"
            @input="setColumnAggFormula(currentHeaderMenuColumn.field, ($event.target as HTMLInputElement).value)"
          >
          <div v-if="currentHeaderMenuColumn.aggFunc === 'custom'" class="zan-grid-aggregate-formula-help">
            <small>引用格式：直接使用字段名，例如 `(score+total)/count`</small>
            <div class="zan-grid-aggregate-current-column">
              <span class="zan-grid-aggregate-current-label">当前列</span>
              <div class="zan-grid-aggregate-current-card">
                <span class="zan-grid-aggregate-current-name">{{ getColumnDisplayLabel(currentHeaderMenuColumn) }}</span>
                <code class="zan-grid-aggregate-current-field">{{ currentHeaderMenuColumn.field }}</code>
              </div>
            </div>
            <div class="zan-grid-aggregate-variable-list">
              <span class="zan-grid-aggregate-variable-label">可引用变量</span>
              <select
                v-if="headerMenuAggregateFormulaVariableItems.length > 0"
                class="zan-grid-aggregate-variable-select"
                :data-testid="`aggregate-formula-select-${currentHeaderMenuColumn.field}`"
                @change="handleAggregateVariableSelect(currentHeaderMenuColumn.field, $event.target as HTMLSelectElement)"
              >
                <option value="">选择变量插入公式</option>
                <option
                  v-for="item in headerMenuAggregateFormulaVariableItems"
                  :key="`header_agg_var_${currentHeaderMenuColumn.field}_${item.field}`"
                  :value="item.field"
                >
                  {{ item.label }}
                </option>
              </select>
              <span v-else class="zan-grid-aggregate-variable-empty">
                暂无，可先给其他列配置聚合
              </span>
            </div>
            <div class="zan-grid-aggregate-quick-list">
              <span class="zan-grid-aggregate-quick-label">快捷插入</span>
              <div>
                <button
                  v-for="item in aggregateFormulaQuickInsertItems"
                  :key="`header_agg_quick_${currentHeaderMenuColumn.field}_${item.key}`"
                  type="button"
                  class="zan-grid-aggregate-quick-token"
                  :data-testid="`aggregate-formula-quick-token-${currentHeaderMenuColumn.field}-${item.key}`"
                  @mousedown.prevent
                  @click="insertAggregateFormulaToken(currentHeaderMenuColumn.field, item.token)"
                >
                  {{ item.token }}
                </button>
              </div>
            </div>
            <div
              class="zan-grid-aggregate-preview"
              :class="{ 'is-error': currentHeaderMenuAggregateFormulaPreviewState.status === 'error' }"
            >
              <span class="zan-grid-aggregate-preview-label">公式预览</span>
              <strong class="zan-grid-aggregate-preview-value">{{ currentHeaderMenuAggregateFormulaPreviewState.text }}</strong>
            </div>
          </div>
          <small v-if="currentHeaderMenuColumn.aggFunc === 'custom'" :class="{ 'is-error': !!getAggregateFormulaError(currentHeaderMenuColumn) }">
            {{ getAggregateFormulaError(currentHeaderMenuColumn) || '仅支持已配置聚合结果字段、数字与 +-*/()' }}
          </small>
        </div>
      </div>

      <div v-if="headerMenuActiveTab === 'actions'" class="zan-grid-header-menu-tab-panel">
        <div v-if="currentHeaderMenuColumn" class="zan-grid-header-menu-section zan-grid-header-menu-actions">
          <template v-if="isHeaderMenuGroupTreeTarget">
            <button v-if="canShowGroupingMenuItems" type="button" @click="applyHeaderMenuAction('toggleGroup')">{{ getHeaderMenuGroupLabel() }}</button>
            <button v-if="canShowGroupingMenuItems" type="button" :disabled="rowGroupFields.length === 0" @click="applyHeaderMenuAction('clearGroups')">清空分组</button>
          </template>
          <template v-else>
            <button type="button" data-testid="header-action-sort-asc" @click="applyHeaderMenuAction('sortAsc')">升序排序</button>
            <button type="button" data-testid="header-action-sort-desc" @click="applyHeaderMenuAction('sortDesc')">降序排序</button>
            <button type="button" data-testid="header-action-clear-sort" @click="applyHeaderMenuAction('clearSort')">清除排序</button>
            <button type="button" @click="applyHeaderMenuAction('toggleHide')">隐藏/显示列</button>
            <button type="button" @click="applyHeaderMenuAction('pinLeft')">左侧固定</button>
            <button type="button" @click="applyHeaderMenuAction('pinRight')">右侧固定</button>
            <button type="button" @click="applyHeaderMenuAction('unpin')">取消固定</button>
            <button type="button" @click="applyHeaderMenuAction('autoSize')">自动列宽</button>
            <button v-if="canShowGroupingMenuItems" type="button" @click="applyHeaderMenuAction('toggleGroup')">{{ getHeaderMenuGroupLabel() }}</button>
            <button v-if="canShowGroupingMenuItems" type="button" :disabled="rowGroupFields.length === 0" @click="applyHeaderMenuAction('clearGroups')">清空分组</button>
          </template>
        </div>
      </div>
    </div>

    <GridHeaderActionMenu
      :visible="headerActionMenu.visible"
      :menu-style="headerActionMenuStyle"
      :is-group-tree-target="isHeaderActionMenuGroupTreeTarget"
      :filterable="currentHeaderActionColumn?.filterable !== false"
      :sortable="isSortableHeaderColumn(currentHeaderActionMenuColumn)"
      :can-use-conditional-format="canUseHeaderActionConditionalFormat"
      :can-show-grouping-items="canShowGroupingMenuItems"
      :can-use-client-grouping="canUseClientGrouping"
      :grouping-unavailable-text="groupingUnavailableText"
      :group-label="getHeaderActionGroupLabel()"
      :has-row-groups="rowGroupFields.length > 0"
      :can-open-columns-panel="canOpenSidePanel('columns')"
      :on-menu-el-change="(el) => { headerActionMenuRef = el }"
      @action="applyHeaderActionMenuAction"
    />

    <GridContextMenu
      :visible="contextMenu.visible"
      :menu-style="contextMenuStyle"
      :items="contextMenuItems"
      :submenus="contextMenuOpenSubmenus"
      :on-menu-el-change="(el) => { contextMenuRef = el }"
      @set-depth="setContextMenuDepth"
      @item-enter="handleContextMenuItemEnter"
      @item-click="handleContextMenuItemClick"
    />

  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import GridContextMenu from './GridContextMenu.vue'
import GridHeaderActionMenu from './GridHeaderActionMenu.vue'
import GridPaginationBar from './GridPaginationBar.vue'
import GridStatusBar from './GridStatusBar.vue'
import {
  applyFilters,
  applyQuickFilter,
  buildDateFilterConditionValue,
  buildNumberFilterConditionValue,
  cloneFilterModelItems,
  createClearedGridFilterRuntimeState,
  removeFilterModelItemsByField,
  updateDateFilterModel,
  updateNumberFilterModel,
  updateSetFilterModel,
  updateTextConditionFilterModel,
  updateTextFilterModel,
  type FilterConditionOperator,
  type TextFilterConditionItem,
  type TextFilterConditionRelation
} from '../utils/filter'
import {
  appendGridAdvancedFilterDraftCondition,
  cloneAdvancedFilterModel,
  createGridAdvancedFilterDraftState,
  getGridAdvancedFilterActiveSummary,
  getGridAdvancedFilterAvailableColumns,
  GRID_ADVANCED_FILTER_OPERATOR_OPTIONS,
  removeGridAdvancedFilterConditionAt,
  type GridAdvancedFilterDraftState
} from '../utils/advancedFilter'
import { clearFormulaField, evaluateFormulasForRow, evaluateFormulasForRows } from '../utils/formula'
import { useGridAsyncTransactions } from '../composables/useGridAsyncTransactions'
import { useGridCellSpans } from '../composables/useGridCellSpans'
import { useGridEditing } from '../composables/useGridEditing'
import { useGridExport } from '../composables/useGridExport'
import { useGridKeyboardNavigation } from '../composables/useGridKeyboardNavigation'
import { useGridRangeClipboard } from '../composables/useGridRangeClipboard'
import { useGridServerModel } from '../composables/useGridServerModel'
import { useGridSortWorker } from '../composables/useGridSortWorker'
import {
  areRowGroupFieldItemsEqual,
  canUseGridClientStructureColumns,
  clearGridRowGroupFields,
  cloneRowGroupFieldItems,
  isGridGroupRowCollapsed,
  moveGridRowGroupField,
  moveGridRowGroupFieldBefore,
  removeGridRowGroupField,
  resolveGridClientStructureState,
  toggleGridRowGroupField,
  toggleGridCollapsedGroupKeySet,
  type GroupRow
} from '../utils/grouping'
import {
  getColumnDisplayLabel as getColumnDisplayLabelFromColumns,
  getColumnLabel as getColumnLabelFromColumns,
  getDetailCellStyle as getDetailCellStyleFromState,
  getDetailTableStyle as getDetailTableStyleFromColumns,
  getGroupingMenuFieldLabel as getGroupingMenuFieldLabelFromColumns,
  getGroupRowValueForField as getGroupRowValueForFieldFromState,
  getGroupTreeButtonStyle as getGroupTreeButtonStyleFromState,
  getGroupTreeLabel as getGroupTreeLabelFromState,
  getTreeToggleButtonStyle as getTreeToggleButtonStyleFromState,
  isGroupTreeField,
  resolveContextMenuGroupField as resolveContextMenuGroupFieldFromState,
  resolveGroupTreeSourceField,
  resolveMenuSourceField
} from '../utils/gridGroupingDisplay'
import {
  buildGridClientFindRowEntries,
  buildGridFindMatches,
  buildGridFindMatchKeySet,
  getActiveGridFindMatchKey,
  getNextGridFindIndex,
  getGridFindMatchKey,
  type GridFindMatchEntry
} from '../utils/gridFind'
import { isEditorInteractionTarget } from '../utils/editorPopup'
import {
  collectTreeExpandableRowIds,
  filterTreeRows,
  resolveEffectiveTreeExpandedRowIds,
  updateTreeExpandedRowIdSet,
  updateTreeSelection
} from '../utils/treeData'
import {
  canRenderMasterDetailToggle,
  collectVisibleMasterDetailParentRowIds,
  getMasterDetailCellValue,
  getMasterDetailJson,
  updateMasterDetailExpandedRowIdSet
} from '../utils/masterDetail'
import { moveColumnByField, reorderColumnsByFields } from '../utils/columnOrder'
import {
  buildGridColumnOffsetMap,
  buildGridColumnPrefixWidths,
  buildGridHeaderGroupCellStyle,
  buildGridRenderColumnStyle,
  buildGridVisibleColumns,
  buildGridVirtualRenderColumns,
  createGridDetailToggleColumn,
  createGridGroupTreeColumn,
  createGridRowNumberColumn,
  createGridSelectionColumn,
  createGridTreeToggleColumn,
  canUseGridColumnVirtualization,
  measureGridAutoColumnWidth,
  getGridAutoFillColumnExtraWidth,
  getGridAutoFillColumnField,
  getGridColumnBaseWidth,
  getGridBaseTotalTableWidth,
  getGridColumnVirtualRange,
  getGridRowNumberWidthBaseCount,
  getGridRowNumberColumnWidth,
  getGridRenderColumnWidth,
  getGridVisibleDataColumns,
  partitionGridColumns,
  updateAllGridAutoColumnWidths,
  updateGridAutoColumnWidth,
  updateGridColumnWidth,
  type GridVirtualRenderColumnItem
} from '../utils/columnSizing'
import {
  buildGridHeaderViewportStyle,
  buildGridRootStyle,
  buildGridTableSizeStyle,
  createGridViewportStabilityState,
  getGridEffectiveScrollTopForLogicalTop,
  getGridEffectiveVirtualContentHeight,
  getGridLogicalVirtualScrollTop,
  getGridViewportRowEndIndex,
  getGridViewportRowStartIndex,
  getGridVirtualContentHeight,
  getGridVirtualEndIndex,
  getGridVirtualPaddingBottom,
  getGridVirtualPaddingTop,
  getGridVirtualRowCount,
  getGridVirtualScrollableHeight,
  getGridVirtualStartIndex,
  getGridVirtualVisibleCount,
  isGridVirtualizationEnabled,
  isGridVirtualScrollNearBottom,
  isGridVirtualScrollNearTop,
  normalizeGridRowHeight,
  resolveStableGridViewportMetrics,
  splitGridVirtualSpacerHeight
} from '../utils/virtualScroll'
import {
  buildGridConditionalFormatColumnStats,
  canUseGridConditionalFormatColumn,
  getGridConditionalFormatRows,
  getGridConditionalFormatNumericValue,
  getGridConditionalFormatStats,
  resolveGridConditionalFormats,
  shouldRenderGridConditionalFormatCell,
  shouldSuppressGridConditionalFormatBackground,
  updateGridColumnConditionalFormat,
  type GridConditionalFormatColumnStatsEntry
} from '../utils/conditionalFormat'
import {
  canStartGridCellEdit,
  canStartGridCellEditorFromClick,
  getGridCellDisplayContent,
  getGridEditorInputValue,
  isGridCellRendererInViewport,
  isGridEditingCellMatch,
  parseGridEditorValue,
  resolveGridCellClickStructuralAction,
  shouldClearGridCellRangeOnCellClick,
  shouldRenderGridCellRenderer,
  shouldRenderGridCellRendererForRow,
  shouldRenderGridSparklineCell,
  shouldSuppressGridCellClickAfterRangeDrag
} from '../utils/cellRendering'
import {
  buildGridFillHandlePatches,
  buildGridFillHandleDragTargetState,
  buildGridCellRangeSelectionState,
  buildGridRangeMatrix,
  buildGridRangeMatrixFromResolver,
  buildGridRangeFillPatches,
  buildGridRangeMatrices,
  buildGridRangeMatricesFromResolver,
  buildGridSelectedRangeData,
  buildGridTabularText,
  buildInitialGridCellRangeDragState,
  buildInitialGridFillHandleDragState,
  canBeginGridCellRangeSelection,
  clampGridCellRangeToRowCount,
  getActiveGridCellRanges,
  hasGridCellRangeSelectionState,
  isGridActiveCell,
  isGridCellInSelectedRange,
  isGridCellRangeAnchor as isGridCellRangeAnchorFromRanges,
  isGridCellRangeHandle as isGridCellRangeHandleFromRange,
  normalizeGridCellRange,
  parseGridClipboardMatrix,
  resolveGridCellRangeDatasetPosition,
  resolveGridCellRangeDragUpdate,
  resolveGridFillHandleDatasetPosition,
  type GridRangeMatrix,
  type GridCellRange,
  type GridFillHandleDragState
} from '../utils/cellRange'
import {
  buildGridDataRowPrefixCounts,
  buildGridRenderRows,
  canRenderGridTreeToggle as canRenderTreeToggle,
  cloneGridRows,
  isGridDetailRowData as isDetailRowData,
  isGridGroupRowData as isGroupRowData,
  isGridLoadingRowData as isLoadingRowData,
  isGridPivotRowData as isPivotRowData,
  isGridSelectableLeafRow as isSelectableLeafRow,
  isGridSyntheticRowData as isSyntheticRowData,
  isGridTreeRowData as isTreeRowData,
  type GridRenderRowItem
} from '../utils/rowKind'
import {
  areGridRowIdSetsEqual,
  buildGridHeaderSelectableRowItems,
  canBeginGridRowNumberSelection,
  canClickGridRowNumberCell,
  getGridGroupLeafRowIds,
  getGridGroupRowSelectionState,
  getGridHeaderSelectionState,
  getGridSelectedRowCount,
  getGridSelectedRows,
  getGridSelectableVisibleRowsInRange,
  isGridRowSelectionChecked,
  isGridRowVisualSelectionActive,
  isGridMultipleRowSelectionMode,
  isGridServerRowSelected,
  pruneGridClientSelectedRowIdSet,
  resolveGridRowClickAction,
  resolveGridRowRangeSelectionAnchorIndex,
  resolveGridRowSelectionToggleAction,
  shouldRenderGridSelectionCheckbox,
  toggleGridRowSelectionSet,
  updateGridRowClickSelectionSet,
  updateGridGroupSelectionSet,
  updateGridRowSelectionSet,
  updateGridVisibleRangeSelectionSet,
  updateGridVisibleSelectionSet
} from '../utils/rowSelection'
import {
  applyGridColumnLayout,
  applyGridColumnStateSnapshot,
  buildGridColumnStateSnapshot,
  prepareGridColumnsForState,
  showAllGridColumns,
  updateGridColumnHidden,
  updateGridColumnPinned
} from '../utils/columnState'
import {
  buildGridToolbarExportButtons,
  buildGridToolbarPanelButtons,
  canOpenGridSidePanel,
  getGridFindStatusText,
  getGridSidePanelTitle,
  isGridStatusBarVisible,
  isGridStatusPanelVisible,
  reconcileGridSideBarRuntimeState,
  resolveGridSideBarConfig,
  resolveGridSideBarToggleState,
  resolveGridStatusBarConfig,
  resolveGridToolbarConfig
} from '../utils/gridToolbar'
import {
  buildGridStatusNumericSummaries,
  getGridSelectedRangeStatus,
  getGridServerAggregationHint,
  getGridStatusDisplayedRows,
  getGridStatusLoadedRows,
  getGridStatusPageRows,
  getGridSortStatusText,
  getGridStatusSummaryScanRows,
  getGridStatusTotalRows,
  isGridStatusSummaryApproximate,
  type GridStatusRangeMatrix
} from '../utils/gridStatusBar'
import {
  buildGridPaginationPageItems,
  clampGridCurrentPage,
  getGridPagedRows,
  getGridPaginationTotalRows,
  getGridTotalPages,
  normalizeGridPageSize,
  normalizeGridPageSizeOptions
} from '../utils/gridPagination'
import {
  applyCellEditToRows,
  applyRowPatchesBatchToRows,
  applyRowPatchToRows,
  applyRowTransactionToRows,
  applyFieldChangesToRows,
  createBatchEditResult,
  deleteBatchEditChange,
  getBatchEditStagedChange,
  groupCellPatchesByRow,
  listBatchEditChanges,
  upsertBatchEditChange
} from '../utils/batchEdit'
import {
  buildEditHistoryEntries,
  pushUndoEntries,
  shiftRedoToUndo,
  shiftUndoToRedo,
  type EditHistoryEntry
} from '../utils/editHistory'
import {
  buildActiveSummaryFields,
  buildAggregateFormulaPreviewState,
  buildAggregateFormulaVariableItems,
  buildPinnedBottomAggregateValueMap,
  canShowPinnedBottomTotals,
  clearGridAggregateFormulaSelectionState,
  clearGridColumnAggregates,
  evaluateCustomAggregateFormula,
  getAggregateFormulaError as getAggregateFormulaErrorFromColumns,
  getAggregateOptionLabel,
  getColumnAggregateOptions,
  getPinnedBottomAggregateDisplayText,
  getPinnedBottomAggregateCellValue,
  getPinnedBottomAggregateTooltipText,
  hasGridServerSummaryValues,
  hasPartialGridServerPinnedBottomData,
  GRID_AGGREGATE_FORMULA_QUICK_INSERT_ITEMS,
  insertAggregateFormulaToken as insertAggregateFormulaTokenValue,
  isNumericAggregateColumn,
  resolveGridHeaderAggregateActionTarget,
  setGridAggregateFormulaSelectionState,
  updateGridColumnAggFormula,
  updateGridColumnAggFunc
} from '../utils/gridAggregation'
import {
  buildInitialGridRowDragState,
  buildInitialGridPointerRowDragState,
  buildTargetGridRowDragState,
  canBeginGridPointerRowDrag,
  canTargetGridRowDrag,
  canUseManagedClientRowDrag,
  getGridRowDragDropPosition,
  isSameGridRowId,
  moveRowById,
  resolveGridRowDragOptions,
  resolveGridRowDropPosition,
  resolveRowDragSourceId as resolveRowDragSourceIdFromState,
  type GridPointerRowDragState,
  type GridRowDragDropPosition,
  type GridRowDragState
} from '../utils/rowDrag'
import {
  buildGridContextMenuItems,
  buildGridContextMenuExtensionContext,
  buildGridContextMenuClearPatches,
  buildGridContextMenuPastePatches,
  buildGridContextMenuPasteTargetMatrices,
  buildGridContextMenuPositionStyle,
  buildGridContextMenuRenderedSubmenus,
  canCutGridContextMenu,
  canOpenGridContextMenu,
  canPasteGridContextMenu,
  clampGridMenuPosition,
  createClosedGridContextMenuState,
  createEmptyGridContextMenuDepthState,
  createOpenGridContextMenuState,
  getGridContextSubmenuPosition,
  getGridClearedCellValue,
  getGridHeaderActionMenuPosition,
  getGridMenuBoundsFromElementRect,
  isGridContextMenuGroupTreeTarget,
  resolveGridContextMenuCopyContext,
  resolveGridContextMenuClearTargetMatrices,
  resolveGridContextMenuCopyActionTarget,
  resolveGridContextMenuCustomItems,
  resolveGridContextMenuCutFallbackTarget,
  resolveGridContextMenuExportAction,
  resolveGridContextMenuFieldActionTarget,
  resolveGridContextMenuGlobalActionTarget,
  resolveGridContextMenuGroupingActionTarget,
  resolveGridContextMenuGroupRowActionTarget,
  resolveGridContextMenuPasteActionTarget,
  resolveGridContextMenuPasteFallbackTarget,
  resolveGridContextMenuSingleCellSelection,
  resolveGridContextMenuClickDispatch,
  resolveGridContextMenuOpenField,
  resolveGridContextMenuTargetColumn,
  resolveGridContextMenuTargetLocalRow,
  resolveGridContextMenuTargetRenderRow,
  resolveGridContextMenuClickIntent,
  resolveGridContextSubmenuEnterState,
  truncateGridContextMenuDepthState,
  updateGridContextMenuPositionState,
  type GridContextMenuAction,
  type GridContextMenuItem,
  type GridContextMenuRuntimeState,
  type GridContextMenuSubmenuState
} from '../utils/gridContextMenu'
import {
  canOpenGridHeaderActionMenu as canOpenHeaderActionMenu,
  canOpenGridHeaderMenu as canOpenHeaderMenu,
  canShowGridHeaderMenuActionsTab,
  canShowGridHeaderMenuAggregateTab,
  canShowGridHeaderMenuFilterSubTabs,
  canShowGridHeaderMenuFilterTab,
  canShowGridHeaderMenuSetFilter,
  canShowGridHeaderMenuSetFilterSourceSwitch,
  buildGridHeaderMenuPositionStyle,
  buildGridHeaderMenuSetFilterOptionsFromItems,
  buildGridHeaderMenuSetFilterOptionsFromRows,
  clearGridColumnFilterPendingInputMap,
  clearGridSideBarConditionFilterStateMap,
  createClearedGridHeaderMenuFilterDraftState,
  createClosedGridHeaderActionMenuState,
  createClosedGridHeaderMenuState,
  createGridHeaderMenuSetFilterSelectionFromOptions,
  createOpenGridHeaderActionMenuState,
  createOpenGridHeaderMenuState,
  filterGridHeaderMenuSetFilterOptions,
  formatGridHeaderMenuSetFilterOptionLabel,
  getGridGroupingUnavailableText,
  getGridHeaderGroupMenuActionLabel,
  getGridHeaderMenuConditionInputPlaceholder,
  getGridHeaderMenuNumberRangeEdgeValue,
  getGridHeaderMenuNumberRangeFromRows,
  getGridHeaderMenuNumberRangeStep,
  getGridHeaderMenuNumberRangeText,
  getGridHeaderMenuTextConditionPlaceholder,
  getGridHeaderMenuDefaultSetFilterSource,
  getGridHeaderMenuSetFilterOptionValues,
  getGridHeaderMenuSetFilterValueSet,
  getGridSortIndicator,
  getGridTextFilterInputValue,
  invertGridHeaderMenuSetFilterVisibleValues,
  isGridHeaderMenuSetFilterAllChecked,
  isGridHeaderMenuServerSetFilterLoading,
  isGridHeaderMenuConditionFilterColumn,
  isGridHeaderMenuGroupTreeTarget,
  isGridSortableHeaderColumn as isSortableHeaderColumn,
  isGridSpecialColumn as isSpecialColumn,
  isGridStructuralColumn as isStructuralColumn,
  normalizeGridHeaderMenuConditionOperator,
  normalizeGridHeaderMenuTextConditionInput,
  normalizeGridHeaderMenuTextConditionModeInput,
  resolveGridHeaderActionMenuActionIntent,
  resolveGridHeaderActionMenuConditionalFormatTarget,
  resolveGridHeaderActionMenuFilterTarget,
  resolveGridHeaderActionMenuGlobalActionTarget,
  resolveGridHeaderMenuTextConditionState,
  resolveGridHeaderMenuActionIntent,
  resolveGridHeaderMenuColumnHiddenToggle,
  resolveGridHeaderMenuDateConditionState,
  resolveGridHeaderMenuDefaultFilterSubTab,
  resolveGridHeaderMenuFieldActionTarget,
  resolveGridHeaderMenuFilterApplyPlan,
  resolveGridHeaderMenuFilterClearPlan,
  resolveGridHeaderMenuFilterDraftState,
  resolveGridHeaderMenuGroupingActionTarget,
  resolveGridHeaderMenuRenderColumn,
  resolveGridHeaderMenuSourceColumn,
  resolveGridHeaderMenuNumberConditionState,
  resolveGridHeaderMenuOpenTabs,
  resolveGridHeaderMenuNumberRangeDraftPatch,
  resolveGridHeaderMenuSetFilterSelection,
  resolveGridHeaderMenuSetFilterSourceChangePlan,
  resolveGridHeaderMenuSortActionTarget,
  resolveGridColumnFilterInputState,
  resolveGridSideBarConditionOperatorChangeState,
  resolveGridSideBarConditionFilterState,
  resolveGridSideBarConditionPrimaryInputState,
  resolveGridSideBarConditionSecondaryInputState,
  toggleGridHeaderMenuSetFilterValue,
  toggleGridHeaderMenuSetFilterVisibleValues,
  updateGridColumnFilterPendingInputMap,
  updateGridHeaderMenuPositionState,
  updateGridSideBarConditionFilterStateMap,
  type GridSideBarConditionFilterState,
  type GridHeaderActionMenuAction,
  type GridHeaderMenuAction,
  type GridHeaderMenuFilterSubTab,
  type GridHeaderMenuPositionState,
  type GridHeaderMenuSetFilterOption,
  type GridHeaderMenuSetFilterSource,
  type GridHeaderMenuTab
} from '../utils/gridHeaderMenu'
import {
  buildGridHeaderGroupExportRows,
  buildGridHeaderGroupRows,
  getGridHeaderGroupDepth,
  getGridHeaderGroupPath as normalizeHeaderGroupPath,
  type GridHeaderGroupCell
} from '../utils/gridHeaderGroups'
import {
  clearGridSortModelField,
  cloneSortModelItems,
  setGridSortModelField,
  toggleGridSortModelField
} from '../utils/sort'
import {
  buildClientSortWorkerRequest,
  getClientPipelineQuickFilterFields,
  hasActiveClientPipelineFilter,
  resolveGridProcessedRows,
  resolveClientSortedRows,
  resolveClientSortWorkerRows,
  runClientRowStructurePipeline,
  runClientFilterPipeline
} from '../utils/clientPipeline'
import {
  arePivotFieldItemsEqual,
  buildPivotChartData,
  buildGridPivotRuntimeResult,
  clonePivotFieldItems,
  type PivotResult
} from '../utils/pivot'
import ConditionalFormatCell from './ConditionalFormatCell.vue'
import SparklineCell from './SparklineCell.vue'
import type {
  CellEditorParams,
  CellRendererParams,
  ColumnDef,
  ConditionalFormatValueStats,
  CsvExportOptions,
  ExcelExportOptions,
  FilterModelItem,
  GridApi,
  GridAdvancedFilterModel,
  GridBatchEditResult,
  GridColumnLayout,
  GridConditionalFormatPreset,
  GridContextMenuContext,
  GridCustomContextMenuItem,
  GridEditChange,
  GridExportKey,
  GridFindMatch,
  GridPivotChartData,
  GridPaginationConfig,
  GridRowDataTransaction,
  GridRowDragOptions,
  GridRowTransactionResult,
  GridSideBarConfig,
  GridSelectedRangeData,
  GridState,
  GridStatusBarConfig,
  GridStatusPanelKey,
  GridToolbarConfig,
  GridToolPanelKey,
  HeaderGroupExportCell,
  MasterDetailColumnDef,
  ServerSideDatasource,
  ServerSideRefreshOptions,
  SortDirection,
  SortModelItem
} from '../types'

const props = withDefaults(defineProps<{
  columns: ColumnDef[]
  columnLayout?: GridColumnLayout[]
  rows: any[]
  pinnedTopRowData?: any[]
  pinnedBottomRowData?: any[]
  asyncTransactionWaitMillis?: number
  enableCellChangeFlash?: boolean
  rowSelection?: 'single' | 'multiple' | boolean
  quickFilterText?: string
  advancedFilterModel?: GridAdvancedFilterModel
  batchEdit?: boolean
  pagination?: GridPaginationConfig
  rowGroupFields?: string[]
  pivotFields?: string[]
  groupIncludeFooter?: boolean
  showRowNumbers?: boolean
  showHeaderFilters?: boolean
  rowNumberOffset?: number
  treeData?: boolean
  treeChildrenField?: string
  treeExpandDefault?: boolean
  masterDetail?: boolean
  detailField?: string
  detailColumns?: MasterDetailColumnDef[]
  detailRowHeight?: number
  height?: string | number
  rowHeight?: number
  deferCellRenderersOnScroll?: boolean
  limitCellRenderersToViewport?: boolean
  getRowId?: (row: any) => string | number
  rowModelType?: 'client' | 'server'
  serverDatasource?: ServerSideDatasource
  serverBlockSize?: number
  serverRowCount?: number
  toolbar?: boolean | GridToolbarConfig
  sideBar?: boolean | GridSideBarConfig
  statusBar?: boolean | GridStatusBarConfig
  rowDrag?: boolean | GridRowDragOptions
  customContextMenuItems?: (context: GridContextMenuContext) => GridCustomContextMenuItem[]
  customContextMenuMode?: 'append' | 'replace'
  onCustomContextMenuItemClick?: (key: string, context: GridContextMenuContext) => void
}>(), {
  pinnedTopRowData: () => [],
  pinnedBottomRowData: () => [],
  asyncTransactionWaitMillis: 50,
  enableCellChangeFlash: false,
  rowSelection: 'single',
  quickFilterText: '',
  advancedFilterModel: null,
  batchEdit: false,
  pagination: () => ({ enabled: false, pageSize: 50 }),
  rowGroupFields: () => [],
  pivotFields: () => [],
  groupIncludeFooter: false,
  showRowNumbers: false,
  showHeaderFilters: false,
  rowNumberOffset: 0,
  treeData: false,
  treeChildrenField: 'children',
  treeExpandDefault: true,
  masterDetail: false,
  detailField: 'detail',
  detailColumns: () => [],
  detailRowHeight: 96,
  height: 480,
  deferCellRenderersOnScroll: true,
  limitCellRenderersToViewport: true,
  rowModelType: 'client',
  serverBlockSize: 500,
  serverRowCount: 0,
  toolbar: true,
  sideBar: true,
  statusBar: false,
  rowDrag: () => ({ enabled: true, managed: true }),
  customContextMenuItems: undefined,
  customContextMenuMode: 'append',
  onCustomContextMenuItemClick: undefined
})

const emit = defineEmits<{
  columnLayoutChange: [layout: GridColumnLayout[]]
  rowClick: [data: any, event: MouseEvent]
  cellClick: [data: any, column: ColumnDef, event: MouseEvent]
  selectionChange: [selectedRows: any[]]
  rangeSelectionChange: []
  sortChange: [sortModel: SortModelItem[]]
  filterChange: [filterModel: FilterModelItem[]]
  batchEditCommit: [result: GridBatchEditResult]
  batchEditRollback: [result: GridBatchEditResult]
  updateRows: [rows: any[]]
}>()

const internalRowIdByObject = new WeakMap<object, string>()
let internalRowIdSeed = 0
const isGridInteractionActive = ref(false)

const escapeAttrSelector = (value: string | number): string => {
  const raw = String(value)
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(raw)
  }
  return raw.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

const ensureInternalRowId = (row: any): string | null => {
  if (!row || typeof row !== 'object') {
    return null
  }

  const objectKey = row as object
  const existing = internalRowIdByObject.get(objectKey)
  if (existing) {
    return existing
  }

  internalRowIdSeed += 1
  const nextId = `zg_row_${internalRowIdSeed}`
  internalRowIdByObject.set(objectKey, nextId)
  return nextId
}

// Allocate fallback IDs only in resolveRowId. Formula copies retain an existing one.
const inheritInternalRowId = (source: any, evaluated: any) => {
  if (source === evaluated || !evaluated || typeof evaluated !== 'object') return
  const sourceId = internalRowIdByObject.get(source)
  if (sourceId) internalRowIdByObject.set(evaluated, sourceId)
}

const evaluateSingleRow = (row: any): any => {
  const evaluated = evaluateFormulasForRow(row)
  inheritInternalRowId(row, evaluated)
  return evaluated
}

const evaluateRows = (rows: any[]): any[] => {
  const evaluated = evaluateFormulasForRows(rows)
  if (evaluated !== rows) {
    for (let i = 0; i < evaluated.length; i += 1) {
      inheritInternalRowId(rows[i], evaluated[i])
    }
  }
  return evaluated
}

const evaluateDiffRows = (prevRows: any[], nextRows: any[]): any[] => {
  let out: any[] | null = null
  const len = nextRows.length
  const sameLen = prevRows.length === len
  for (let i = 0; i < len; i += 1) {
    const row = nextRows[i]
    if (sameLen && row === prevRows[i]) {
      continue
    }
    const evaluated = evaluateSingleRow(row)
    if (evaluated !== row) {
      if (!out) {
        out = nextRows.slice()
      }
      out[i] = evaluated
    }
  }
  return out || nextRows
}

const evaluateTransactionPlanRows = (
  rows: any[],
  addedRows: any[],
  updatedRows: any[]
): { rows: any[]; add: any[]; update: any[] } => {
  if (addedRows.length === 0 && updatedRows.length === 0) {
    return { rows, add: addedRows, update: updatedRows }
  }
  const targetSet = new Set<any>()
  for (let i = 0; i < addedRows.length; i += 1) {
    targetSet.add(addedRows[i])
  }
  for (let i = 0; i < updatedRows.length; i += 1) {
    targetSet.add(updatedRows[i])
  }

  let outRows: any[] | null = null
  let evaluatedMap: Map<any, any> | null = null
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]
    if (!targetSet.has(row)) {
      continue
    }
    const evaluated = evaluateSingleRow(row)
    if (evaluated !== row) {
      if (!outRows) {
        outRows = rows.slice()
      }
      if (!evaluatedMap) {
        evaluatedMap = new Map()
      }
      outRows[i] = evaluated
      evaluatedMap.set(row, evaluated)
    }
  }

  if (!evaluatedMap) {
    return { rows, add: addedRows, update: updatedRows }
  }
  return {
    rows: outRows || rows,
    add: addedRows.map((row) => evaluatedMap!.get(row) ?? row),
    update: updatedRows.map((row) => evaluatedMap!.get(row) ?? row)
  }
}

const advancedFilterOperatorOptions = GRID_ADVANCED_FILTER_OPERATOR_OPTIONS

const resolvedToolbarConfig = computed(() => resolveGridToolbarConfig(props.toolbar))
const resolvedSideBarConfig = computed(() => resolveGridSideBarConfig(props.sideBar))
const resolvedStatusBarConfig = computed(() => resolveGridStatusBarConfig(props.statusBar))
const resolvedRowDragOptions = computed(() => resolveGridRowDragOptions(props.rowDrag))
const headerFiltersVisible = computed(() => props.showHeaderFilters !== false)

const canOpenSidePanel = (panel: GridToolPanelKey) => {
  return canOpenGridSidePanel(resolvedSideBarConfig.value, panel)
}

const canShowGroupingMenuItems = computed(() => canOpenSidePanel('groups'))

const toolbarPanelButtons = computed(() => {
  return buildGridToolbarPanelButtons(resolvedToolbarConfig.value, resolvedSideBarConfig.value)
})

const toolbarExportButtons = computed(() => {
  return buildGridToolbarExportButtons(resolvedToolbarConfig.value)
})

const hasToolbarPanelButton = (panel: GridToolPanelKey) => {
  return toolbarPanelButtons.value.some(button => button.key === panel)
}

const hasToolbarExportButton = (key: GridExportKey) => {
  return toolbarExportButtons.value.some(button => button.key === key)
}

const statusBarVisible = computed(() => {
  return isGridStatusBarVisible(resolvedStatusBarConfig.value)
})

const isStatusPanelVisible = (panel: GridStatusPanelKey) => {
  return isGridStatusPanelVisible(resolvedStatusBarConfig.value, panel)
}

const localColumns = ref<ColumnDef[]>(prepareGridColumnsForState(props.columns))
const emitColumnLayout = () => {
  emit('columnLayoutChange', localColumns.value.map(({ field, width, hide, pinned }) => ({ field, width, hide, pinned })))
}
const localRows = shallowRef<any[]>([])
const aggregateFormulaInputRefs = new Map<string, HTMLInputElement>()
const aggregateFormulaSelectionState = ref<Record<string, { start: number; end: number }>>({})
const aggregateFormulaPendingSelectionRestore = ref<Record<string, { start: number; end: number }>>({})
const quickFilterText = ref(String(props.quickFilterText || ''))
const quickFilterAppliedText = ref(String(props.quickFilterText || ''))
const sortModel = ref<SortModelItem[]>([])
const filterModel = ref<FilterModelItem[]>([])
const advancedFilterModel = ref<GridAdvancedFilterModel>(cloneAdvancedFilterModel(props.advancedFilterModel || null))
const advancedFilterDraft = ref<GridAdvancedFilterDraftState>({
  relation: 'and',
  field: '',
  operator: 'contains',
  value: '',
  valueTo: ''
})

const currentPage = ref(1)
const pageSize = ref(normalizeGridPageSize(props.pagination?.pageSize || 50))

// Selection operations replace the entire set. Avoid reactive has() calls for every row.
const selectedRowIdSet = shallowRef<Set<string | number>>(new Set())
const serverSelectAllActive = ref(false)
const serverDeselectedRowIdSet = ref<Set<string | number>>(new Set())
const {
  editingCell,
  batchEditActive,
  batchEditChangeMap,
  undoStack,
  redoStack,
  parseEditorValue,
  isEditingCell,
  isBatchEditedCell,
  getEffectiveCellValue,
  getEditorInputValue,
  startCellEdit,
  cancelCellEdit,
  commitCellEdit,
  handleCellEditorBlur,
  applyRowPatch,
  updateRow,
  applyCellPatches,
  startBatchEdit,
  commitBatchEdit,
  rollbackBatchEdit,
  undoLastEdit,
  redoLastEdit
} = useGridEditing({
  getRowModelType: () => props.rowModelType,
  getBatchEditProp: () => props.batchEdit,
  getServerDatasource: () => props.serverDatasource,
  getGridRootEl: () => gridRootRef.value,
  localRows,
  localColumns,
  getRenderColumns: () => renderColumns.value,
  getProcessedRows: () => processedRows.value,
  setActiveCell: (cell) => { activeCell.value = cell },
  onRestoreCellFocus: (rowId, field) => { focusGridCellElement(rowId, field) },
  clearSortedRowsState: () => { sortedRowsState.value = null },
  isStructuralColumn: (col) => isStructuralColumn(col),
  resolveRowId,
  evaluateDiffRows,
  escapeAttrSelector: (value) => escapeAttrSelector(value),
  findServerCachedRowById: (rowId) => findServerCachedRowById(rowId),
  patchServerCachedRow: (rowId, data, opts) => patchServerCachedRow(rowId, data, opts),
  queueServerRefreshAfterMutation: (result, opts) => queueServerRefreshAfterMutation(result, opts),
  emitClientRowsUpdate: () => emitClientRowsUpdate(),
  emitCurrentRowsUpdate: () => emitCurrentRowsUpdate(),
  emitBatchEditCommit: (result) => emit('batchEditCommit', result),
  emitBatchEditRollback: (result) => emit('batchEditRollback', result)
})
const draggingHeaderField = ref('')
const draggingPanelColumnField = ref('')
const draggingPanelGroupField = ref('')
const columnResizeState = ref<{
  field: string
  startX: number
  startWidth: number
} | null>(null)
let lastSyncedPropRowGroupFields = cloneRowGroupFieldItems(props.rowGroupFields)
const rowGroupFields = ref<string[]>([...lastSyncedPropRowGroupFields])
let lastSyncedPropPivotFields = clonePivotFieldItems(props.pivotFields)
const pivotFields = ref<string[]>([...lastSyncedPropPivotFields])
const collapsedGroupKeys = ref<Set<string>>(new Set())
const expandedTreeRowIds = ref<Set<string | number>>(new Set())
const expandedDetailRowIds = ref<Set<string | number>>(new Set())
const renderedDetailRowIds = ref<Set<string | number>>(new Set())
const sideBarVisible = ref(false)
const activeSidePanel = ref<GridToolPanelKey>(resolvedSideBarConfig.value.defaultPanel || 'columns')
const initialColumns = ref<ColumnDef[]>(prepareGridColumnsForState(props.columns))
const headerMenu = ref<GridHeaderMenuPositionState>(createClosedGridHeaderMenuState())
const headerActionMenu = ref<GridHeaderMenuPositionState>(createClosedGridHeaderActionMenuState())
const contextMenu = ref<GridContextMenuRuntimeState>(createClosedGridContextMenuState())
const contextMenuOpenPath = ref<string[]>([])
const contextMenuSubmenus = ref<ContextMenuSubmenuState[]>([])

const findText = ref('')
type InternalFindMatch = GridFindMatchEntry

const findMatches = ref<InternalFindMatch[]>([])
const activeFindIndex = ref(-1)
const findInputRef = ref<HTMLInputElement | null>(null)
const gridRootRef = ref<HTMLElement | null>(null)
const bodyRef = ref<HTMLElement | null>(null)
const headerViewportRef = ref<HTMLElement | null>(null)
const headerMenuRef = ref<HTMLElement | null>(null)
const headerActionMenuRef = ref<HTMLElement | null>(null)
const contextMenuRef = ref<HTMLElement | null>(null)
const virtualScrollTop = ref(0)
const virtualScrollLeft = ref(0)
const {
  cellRangeDragActive,
  cellRangeAnchor,
  cellRangeSelection,
  cellRangeSelections,
  cellRangePreserveSelectionOnDrag,
  suppressNextCellClickAfterRangeDrag,
  fillHandleDragState,
  renderColumnFieldIndexMap,
  normalizeCellRange,
  getActiveCellRangeSelections,
  setCellRangeSelection,
  clearCellRangeSelection,
  beginCellRangeSelection,
  extendCellRangeSelection,
  extendCellRangeSelectionFromPointer,
  finalizeCellRangeSelection,
  isCellInSelectedRange,
  isCellRangeAnchor,
  isCellRangeHandle,
  removeFillHandleListeners,
  beginFillHandleDrag,
  resolveRangeRowByIndex,
  getSelectedRangeMatrices,
  getSelectedRangeData,
  copyTextToClipboard,
  readClipboardText,
  resolveSingleCellSelectionContext,
  pasteTextToRange,
  copyCurrentSelection,
  clearCopiedCells,
  fillSelectedRangeFromActiveCell,
  getCellRanges,
  addCellRange,
  clearRangeSelection
} = useGridRangeClipboard({
  getRowModelType: () => props.rowModelType,
  getRenderColumns: () => renderColumns.value,
  getVisibleColumns: () => visibleColumns.value,
  getRenderRows: () => renderRows.value,
  getPagedRows: () => pagedRows.value,
  getActiveCell: () => activeCell.value,
  getIsColumnResizing: () => !!columnResizeState.value,
  getIsEditing: () => !!editingCell.value,
  getServerRowAt: (index, allowFetch) => getServerRowAt(index, allowFetch),
  resolveRowId,
  isStructuralColumn: (col) => isStructuralColumn(col),
  parseEditorValue,
  formatCell: (row, col, rowId) => formatCell(row, col, rowId),
  applyCellPatches,
  getCopyContext: () => resolveCopyContext(),
  emitRangeSelectionChange: () => emit('rangeSelectionChange')
})
const rowDragState = ref<GridRowDragState | null>(null)
const pointerRowDragState = ref<GridPointerRowDragState | null>(null)
const rowSelectionDragState = ref<{
  anchorRowIndex: number
  preserveExisting: boolean
  baseSelectedRowIds: Array<string | number>
} | null>(null)
const rowSelectionAnchorIndex = ref<number | null>(null)

const QUICK_FILTER_DEBOUNCE_MS = 120
const COLUMN_FILTER_DEBOUNCE_MS = 120
let quickFilterDebounceTimer: ReturnType<typeof setTimeout> | null = null
const columnFilterInputMap = ref<Record<string, string>>({})
const columnFilterDebounceTimers = new Map<string, ReturnType<typeof setTimeout>>()
const sideBarConditionFilterStateMap = ref<Record<string, SideBarConditionFilterState>>({})
const headerRowConditionFilterStateMap = ref<Record<string, SideBarConditionFilterState>>({})
const sideBarConditionDebounceTimers = new Map<string, ReturnType<typeof setTimeout>>()
let lastBodyScrollTop = 0
let lastBodyScrollLeft = 0
const cellRendererScrollActive = ref(false)
let resizeFrameId: number | null = null
let pendingResizeClientX: number | null = null
let bodyScrollFrameId: number | null = null
let pendingBodyScrollTarget: HTMLElement | null = null
let pendingBodyScrollTop = 0
let pendingBodyScrollLeft = 0
let cellRendererScrollIdleTimer: ReturnType<typeof setTimeout> | null = null
let headerScrollFrameId: number | null = null
let syncingHeaderFromBody = false
let syncingBodyFromHeader = false
let scrollbarMeasureFrameId: number | null = null
let bodyResizeObserver: ResizeObserver | null = null
let clampScrollFrameId: number | null = null

const WORKER_SORT_THRESHOLD = 50000
const {
  sortWorkerState,
  sortedRowsState,
  sortWorkerErrorCount,
  sortWorkerRowsSnapshot,
  shouldUseSortWorker,
  startWorkerSortIfNeeded,
  terminateSortWorker
} = useGridSortWorker({
  getRowModelType: () => props.rowModelType,
  isPivotMode: () => isPivotMode.value,
  localRows,
  threshold: WORKER_SORT_THRESHOLD
})

const {
  serverBlockCache,
  serverBlockLoading,
  serverRowCount,
  serverEditedCellMap,
  serverSummaryValues,
  serverSummaryScope,
  serverBlockSize,
  bumpServerRequestVersion,
  getLoadedServerRowEntries,
  getLoadedServerRows,
  hasActiveServerQueryConstraints,
  clearServerBlockCache,
  refreshServerData,
  areAllServerRowsLoaded,
  replaceLoadedServerRows,
  setServerEditedRowValues,
  deleteServerEditedRowValues,
  queueServerRefreshAfterMutation,
  loadServerBlock,
  getServerRowAt,
  findServerCachedRowById,
  patchServerCachedRow
} = useGridServerModel({
  getRowModelType: () => props.rowModelType,
  getServerDatasource: () => props.serverDatasource,
  getServerBlockSize: () => props.serverBlockSize,
  getServerRowCountProp: () => props.serverRowCount,
  sortModel,
  filterModel,
  quickFilterText,
  quickFilterAppliedText,
  getActiveSummaryFields: () => activeSummaryFields.value,
  resolveRowId,
  evaluateRows,
  resetViewport: () => resetServerViewport(),
  onResetCacheMeta: () => {
    selectedRowIdSet.value = new Set()
    serverSelectAllActive.value = false
    serverDeselectedRowIdSet.value = new Set()
    headerMenuServerFullSetFilterOptions.value = {}
    headerMenuServerFullSetFilterLoadingField.value = ''
  },
  onInvalidateServerSummaryMeta: () => {
    headerMenuServerFullSetFilterOptions.value = {}
    headerMenuServerFullSetFilterLoadingField.value = ''
  }
})

const DEFAULT_BASE_ROW_HEIGHT_PX = 36
const DEFAULT_VIRTUAL_ROW_HEIGHT = DEFAULT_BASE_ROW_HEIGHT_PX
const VIRTUAL_BUFFER_ROWS = 8
const DOM_TOP_SNAP_ROWS = 12
const DOM_BOTTOM_SNAP_ROWS = 4
const MAX_VIRTUAL_SCROLL_HEIGHT_PX = 22_000_000
const SCROLL_HEIGHT_PROBE_PX = 67_000_000
const MAX_STABLE_VIRTUAL_CONTENT_HEIGHT_PX = 12_000_000
const MAX_SINGLE_SPACER_HEIGHT_PX = 250_000
const HORIZONTAL_BUFFER_PX = 240
const HEADER_MAIN_HEIGHT_PX = 36
const HEADER_FILTER_HEIGHT_PX = 36
const STATUS_SUMMARY_MAX_SCAN_ROWS = 5000
const CELL_RENDERER_SCROLL_IDLE_MS = 90
const resolveBrowserMaxScrollHeight = () => {
  if (typeof document !== 'undefined' && document.body) {
    const probeHost = document.createElement('div')
    probeHost.style.cssText = [
      'position:absolute',
      'top:-99999px',
      'left:-99999px',
      'width:1px',
      'height:1px',
      'overflow:scroll',
      'visibility:hidden',
      'pointer-events:none'
    ].join(';')

    const probeContent = document.createElement('div')
    probeContent.style.width = '1px'
    probeContent.style.height = `${SCROLL_HEIGHT_PROBE_PX}px`
    probeHost.appendChild(probeContent)
    document.body.appendChild(probeHost)

    probeHost.scrollTop = SCROLL_HEIGHT_PROBE_PX
    const clampedScrollable = Math.max(0, probeHost.scrollTop)
    const measuredHeight = Math.max(0, clampedScrollable + probeHost.clientHeight)

    probeHost.remove()

    if (Number.isFinite(measuredHeight) && measuredHeight >= 1_000_000) {
      return measuredHeight
    }
  }

  if (typeof navigator === 'undefined') {
    return MAX_VIRTUAL_SCROLL_HEIGHT_PX
  }

  const ua = navigator.userAgent || ''
  if (/Firefox/i.test(ua)) {
    return 17_000_000
  }
  if (/Chrome|Chromium|Edg|Safari/i.test(ua)) {
    return 22_000_000
  }
  return MAX_VIRTUAL_SCROLL_HEIGHT_PX
}

const BROWSER_MAX_SCROLL_HEIGHT_PX = resolveBrowserMaxScrollHeight()
const EFFECTIVE_MAX_VIRTUAL_CONTENT_HEIGHT_PX = Math.min(
  BROWSER_MAX_SCROLL_HEIGHT_PX,
  MAX_STABLE_VIRTUAL_CONTENT_HEIGHT_PX
)
const resolveConfiguredRowHeightPx = () => {
  return normalizeGridRowHeight(props.rowHeight, DEFAULT_BASE_ROW_HEIGHT_PX)
}
const configuredRowHeightPx = computed(() => {
  return resolveConfiguredRowHeightPx()
})
const virtualRowHeight = ref(resolveConfiguredRowHeightPx())

const pagination = computed(() => ({
  enabled: !!props.pagination?.enabled,
  pageSize: pageSize.value,
  pageSizeOptions: normalizeGridPageSizeOptions(props.pagination?.pageSizeOptions, pageSize.value)
}))

const setPageSize = (value: string | number) => {
  const nextPageSize = normalizeGridPageSize(value, pageSize.value)
  if (nextPageSize === pageSize.value) {
    return
  }

  pageSize.value = nextPageSize
  currentPage.value = 1
}

const setCurrentPage = (value: string | number) => {
  currentPage.value = clampGridCurrentPage(Number(value), totalPages.value)
}

const gridStyle = computed(() => {
  return buildGridRootStyle(props.height, configuredRowHeightPx.value)
})

const headerMenuStyle = computed(() => buildGridHeaderMenuPositionStyle(headerMenu.value))

const headerActionMenuStyle = computed(() => buildGridHeaderMenuPositionStyle(headerActionMenu.value))

const verticalScrollbarWidthRef = ref(0)
const bodyClientWidthRef = ref(0)
const bodyClientHeightRef = ref(0)
const domScrollableHeightRef = ref(0)

const measureVirtualRowHeight = () => {
  const body = bodyRef.value
  if (!body) {
    return
  }

  const probeCell = body.querySelector('tbody tr:not(.zan-grid-virtual-spacer) td:not(.is-spacer-column)') as HTMLElement | null
  if (!probeCell) {
    return
  }

  const rectHeight = probeCell.getBoundingClientRect().height
  const measured = Number.isFinite(rectHeight) && rectHeight > 0
    ? Math.round(rectHeight)
    : Number.NaN
  const next = Number.isFinite(measured) && measured > 0 ? measured : resolveConfiguredRowHeightPx()

  if (virtualRowHeight.value !== next) {
    virtualRowHeight.value = next
  }
}

const viewportStabilityState = createGridViewportStabilityState()

const measureVerticalScrollbarWidth = () => {
  const body = bodyRef.value
  if (!body) {
    verticalScrollbarWidthRef.value = 0
    bodyClientWidthRef.value = 0
    bodyClientHeightRef.value = 0
    domScrollableHeightRef.value = 0
    viewportStabilityState.layoutKey = ''
    viewportStabilityState.locked = false
    viewportStabilityState.toggleCount = 0
    return
  }

  const rect = body.getBoundingClientRect()
  const metrics = resolveStableGridViewportMetrics(
    {
      clientWidth: body.clientWidth,
      clientHeight: body.clientHeight,
      offsetWidth: body.offsetWidth,
      offsetHeight: body.offsetHeight,
      scrollHeight: body.scrollHeight,
      rectWidth: rect.width,
      layoutKey: `${baseTotalTableWidth.value}:${virtualRowCount.value}:${configuredRowHeightPx.value}`
    },
    viewportStabilityState
  )

  if (bodyClientWidthRef.value !== metrics.clientWidth) {
    bodyClientWidthRef.value = metrics.clientWidth
  }
  if (bodyClientHeightRef.value !== metrics.clientHeight) {
    bodyClientHeightRef.value = metrics.clientHeight
  }
  if (domScrollableHeightRef.value !== metrics.scrollableHeight) {
    domScrollableHeightRef.value = metrics.scrollableHeight
  }
  if (verticalScrollbarWidthRef.value !== metrics.verticalScrollbarWidth) {
    verticalScrollbarWidthRef.value = metrics.verticalScrollbarWidth
  }
}

const scheduleMeasureVerticalScrollbarWidth = () => {
  if (scrollbarMeasureFrameId !== null) {
    return
  }
  scrollbarMeasureFrameId = requestAnimationFrame(() => {
    scrollbarMeasureFrameId = null
    measureVirtualRowHeight()
    measureVerticalScrollbarWidth()
  })
}

const bindBodyScrollbarObserver = () => {
  if (bodyResizeObserver) {
    bodyResizeObserver.disconnect()
    bodyResizeObserver = null
  }

  if (typeof ResizeObserver === 'undefined') {
    return
  }

  const body = bodyRef.value
  if (!body) {
    return
  }

  bodyResizeObserver = new ResizeObserver(() => {
    scheduleMeasureVerticalScrollbarWidth()
  })
  bodyResizeObserver.observe(body)
}

const verticalScrollbarWidth = computed(() => {
  return verticalScrollbarWidthRef.value
})

const headerViewportStyle = computed(() => {
  return buildGridHeaderViewportStyle(verticalScrollbarWidth.value)
})

const contextMenuStyle = computed(() => buildGridContextMenuPositionStyle(contextMenu.value))

const contextMenuOpenSubmenus = computed(() => {
  return buildGridContextMenuRenderedSubmenus(contextMenuSubmenus.value)
})

const canUseClientGrouping = computed(() => {
  return canUseGridClientStructureColumns({
    rowModelType: props.rowModelType,
    treeData: props.treeData,
    masterDetail: props.masterDetail
  })
})

const canUseClientPivot = computed(() => {
  return canUseGridClientStructureColumns({
    rowModelType: props.rowModelType,
    treeData: props.treeData,
    masterDetail: props.masterDetail
  })
})

const resetClientStructureViewState = () => {
  sortedRowsState.value = null
  editingCell.value = null
  activeCell.value = null
  if (hasGridCellRangeSelectionState(cellRangeSelections.value, cellRangeSelection.value)) {
    clearCellRangeSelection()
  }
  const nextSelectedRowIds = new Set<string | number>()
  const hadSelection = selectedRowIdSet.value.size > 0
    || serverSelectAllActive.value
    || serverDeselectedRowIdSet.value.size > 0
  selectedRowIdSet.value = nextSelectedRowIds
  serverSelectAllActive.value = false
  serverDeselectedRowIdSet.value = new Set()
  if (hadSelection) {
    emitSelectionChange()
  }
  collapsedGroupKeys.value = new Set()
  currentPage.value = 1
}

const applyInternalClientStructureState = (nextState: {
  rowGroupFields?: string[] | null | undefined
  pivotFields?: string[] | null | undefined
}) => {
  const resolvedState = resolveGridClientStructureState({
    rowModelType: props.rowModelType,
    treeData: props.treeData,
    masterDetail: props.masterDetail,
    currentRowGroupFields: rowGroupFields.value,
    currentPivotFields: pivotFields.value,
    nextRowGroupFields: nextState.rowGroupFields,
    nextPivotFields: nextState.pivotFields,
    hasRowGroupFields: Object.prototype.hasOwnProperty.call(nextState, 'rowGroupFields'),
    hasPivotFields: Object.prototype.hasOwnProperty.call(nextState, 'pivotFields'),
    clonePivotFields: clonePivotFieldItems,
    arePivotFieldsEqual: arePivotFieldItemsEqual
  })
  if (!resolvedState.changed) {
    return false
  }
  rowGroupFields.value = resolvedState.rowGroupFields
  pivotFields.value = resolvedState.pivotFields
  resetClientStructureViewState()
  return true
}

const setInternalRowGroupFields = (fields: string[] | null | undefined) => {
  return applyInternalClientStructureState({ rowGroupFields: fields })
}

const syncRowGroupFieldsFromProps = (
  fields: string[] | null | undefined,
  options?: { force?: boolean }
) => {
  const nextFields = cloneRowGroupFieldItems(fields)
  const force = !!options?.force
  if (!force && areRowGroupFieldItemsEqual(lastSyncedPropRowGroupFields, nextFields)) {
    return false
  }
  lastSyncedPropRowGroupFields = nextFields
  return setInternalRowGroupFields(nextFields)
}

const setInternalPivotFields = (fields: string[] | null | undefined) => {
  return applyInternalClientStructureState({ pivotFields: fields })
}

const togglePivotField = (field: string) => {
  if (!field) {
    return
  }
  const current = pivotFields.value
  const next = current.includes(field)
    ? current.filter(item => item !== field)
    : [...current, field]
  setInternalPivotFields(next)
}

const clearPivotFields = () => {
  setInternalPivotFields([])
}

const customPinnedTopRows = computed(() => {
  return Array.isArray(props.pinnedTopRowData) ? props.pinnedTopRowData : []
})

const customPinnedBottomRows = computed(() => {
  return Array.isArray(props.pinnedBottomRowData) ? props.pinnedBottomRowData : []
})

const formatPinnedRowCell = (row: any, column: ColumnDef): string => {
  if (!row || !column || isStructuralColumn(column)) {
    return ''
  }
  const rawValue = row[column.field]
  if (typeof column.formatter === 'function') {
    return String(column.formatter(rawValue, row) ?? '')
  }
  return rawValue === null || rawValue === undefined ? '' : String(rawValue)
}

const getRenderColumnAriaColIndex = (field: string): number | undefined => {
  const index = renderColumnFieldIndexMap.value.get(field)
  return index !== undefined ? index + 1 : undefined
}

const getColumnAriaSort = (column: ColumnDef): 'ascending' | 'descending' | 'none' | undefined => {
  if (!isSortableHeaderColumn(column)) {
    return undefined
  }
  const item = sortModel.value.find(entry => entry.field === column.field)
  if (!item) {
    return 'none'
  }
  return item.sort === 'asc' ? 'ascending' : 'descending'
}

const syncPivotFieldsFromProps = (
  fields: string[] | null | undefined,
  options?: { force?: boolean }
) => {
  const nextFields = clonePivotFieldItems(fields)
  const force = !!options?.force
  if (!force && arePivotFieldItemsEqual(lastSyncedPropPivotFields, nextFields)) {
    return false
  }
  lastSyncedPropPivotFields = nextFields
  return setInternalPivotFields(nextFields)
}

const getGridMenuViewport = () => {
  return {
    width: typeof window !== 'undefined' ? window.innerWidth : 1440,
    height: typeof window !== 'undefined' ? window.innerHeight : 900
  }
}

const clampFixedMenuPosition = (x: number, y: number, width?: number, height?: number) => {
  return clampGridMenuPosition({ x, y }, getGridMenuViewport(), { width, height })
}

const clampMenuPositionToElement = (element: HTMLElement | null, x: number, y: number) => {
  if (!element) {
    return clampFixedMenuPosition(x, y)
  }

  const rect = element.getBoundingClientRect()
  const bounds = getGridMenuBoundsFromElementRect(rect)
  return clampFixedMenuPosition(x, y, bounds.width, bounds.height)
}

const currentHeaderMenuColumn = computed(() => {
  return resolveGridHeaderMenuSourceColumn({
    field: headerMenu.value.field,
    columns: localColumns.value
  })
})

const currentHeaderActionColumn = computed(() => {
  return resolveGridHeaderMenuSourceColumn({
    field: headerActionMenu.value.field,
    columns: localColumns.value
  })
})

const currentHeaderActionMenuColumn = computed(() => {
  return resolveGridHeaderMenuRenderColumn({
    field: headerActionMenu.value.field,
    columns: renderColumns.value
  })
})

const isHeaderMenuGroupTreeTarget = computed(() => isGridHeaderMenuGroupTreeTarget(headerMenu.value.field))
const isHeaderActionMenuGroupTreeTarget = computed(() => isGridHeaderMenuGroupTreeTarget(headerActionMenu.value.field))
const canUseHeaderActionConditionalFormat = computed(() => {
  return canUseGridConditionalFormatColumn(currentHeaderActionColumn.value, isSpecialColumn)
})

type HeaderMenuConditionOperator = FilterConditionOperator
type HeaderMenuSetFilterSource = GridHeaderMenuSetFilterSource
type HeaderMenuTab = GridHeaderMenuTab
type HeaderMenuFilterSubTab = GridHeaderMenuFilterSubTab
type HeaderMenuTextConditionMode = 'exact' | 'fuzzy'
type HeaderMenuTextConditionRelation = TextFilterConditionRelation

type SetFilterOption = GridHeaderMenuSetFilterOption

type ContextMenuAction = GridContextMenuAction
type ContextMenuItem = GridContextMenuItem
type ContextMenuSubmenuState = GridContextMenuSubmenuState

type HeaderMenuTextConditionItem = TextFilterConditionItem
type SideBarConditionFilterState = GridSideBarConditionFilterState

type VirtualRenderColumnItem = GridVirtualRenderColumnItem

type RenderRowItem = GridRenderRowItem

type ConditionalFormatColumnStatsEntry = GridConditionalFormatColumnStatsEntry

type CellRange = GridCellRange

type RangeMatrix = GridRangeMatrix

type HeaderGroupCell = GridHeaderGroupCell

const normalizeHeaderMenuConditionOperator = (value: any): HeaderMenuConditionOperator => {
  return normalizeGridHeaderMenuConditionOperator(value)
}

const resolveDefaultHeaderMenuSetFilterSource = (): HeaderMenuSetFilterSource => {
  return getGridHeaderMenuDefaultSetFilterSource(props.rowModelType)
}

const headerMenuFilterInput = ref('')
const headerMenuFilterInputSecondary = ref('')
const headerMenuConditionOperator = ref<HeaderMenuConditionOperator>('eq')
const headerMenuActiveTab = ref<HeaderMenuTab>('filter')
const headerMenuFilterSubTab = ref<HeaderMenuFilterSubTab>('condition')
const headerMenuTextConditionRelation = ref<HeaderMenuTextConditionRelation>('and')
const headerMenuTextConditionMode = ref<HeaderMenuTextConditionMode>('fuzzy')
const headerMenuTextConditionInput = ref('')
const headerMenuSetFilterSearch = ref('')
const headerMenuSetFilterSource = ref<HeaderMenuSetFilterSource>(resolveDefaultHeaderMenuSetFilterSource())
const headerMenuSetFilterSelection = ref<Set<string>>(new Set())
const headerMenuServerFullSetFilterOptions = ref<Record<string, SetFilterOption[]>>({})
const headerMenuServerFullSetFilterLoadingField = ref('')
const activeCell = ref<{ rowId: string | number; field: string } | null>(null)

const sortStatusText = computed(() => {
  return getGridSortStatusText({
    rowModelType: props.rowModelType,
    running: sortWorkerState.value.running,
    fallback: sortWorkerState.value.fallback
  })
})

const findStatusText = computed(() => {
  return getGridFindStatusText(findText.value, findMatches.value.length, activeFindIndex.value)
})

const activeFindMatch = computed(() => {
  if (activeFindIndex.value < 0 || activeFindIndex.value >= findMatches.value.length) {
    return null
  }
  return findMatches.value[activeFindIndex.value]
})

const isHeaderMenuConditionFilterColumn = computed(() => {
  return isGridHeaderMenuConditionFilterColumn(currentHeaderMenuColumn.value)
})

const canShowHeaderFilter = (column: ColumnDef | null | undefined) => {
  return resolveColumnFilterInputState(column).visible
}

const resolveFilterSourceField = (column: ColumnDef | null | undefined) => {
  return resolveColumnFilterInputState(column).sourceField
}

const resolveSourceColumnForFilter = (column: ColumnDef | null | undefined) => {
  return resolveColumnFilterInputState(column).sourceColumn
}

const isConditionFilterColumn = (column: ColumnDef) => {
  return isGridHeaderMenuConditionFilterColumn(resolveSourceColumnForFilter(column) || column)
}

const resolveHeaderRowConditionState = (column: ColumnDef) => {
  const resolvedColumn = resolveSourceColumnForFilter(column) || column
  return resolveGridSideBarConditionFilterState({
    column: resolvedColumn,
    draftStateMap: headerRowConditionFilterStateMap.value,
    filterModel: filterModel.value
  })
}

const setHeaderRowConditionState = (field: string, state: SideBarConditionFilterState) => {
  headerRowConditionFilterStateMap.value = updateGridSideBarConditionFilterStateMap(
    headerRowConditionFilterStateMap.value,
    field,
    state
  )
}

const clearHeaderRowConditionState = (field: string) => {
  headerRowConditionFilterStateMap.value = clearGridSideBarConditionFilterStateMap(
    headerRowConditionFilterStateMap.value,
    field
  )
}

const resolveHeaderRowConditionField = (column: ColumnDef) => {
  return resolveFilterSourceField(column) || column.field
}

const getHeaderRowConditionOperatorValue = (column: ColumnDef): HeaderMenuConditionOperator => {
  return resolveHeaderRowConditionState(column).operator
}

const getHeaderRowConditionPrimaryInputValue = (column: ColumnDef): string => {
  return resolveHeaderRowConditionState(column).primary
}

const getHeaderRowConditionSecondaryInputValue = (column: ColumnDef): string => {
  return resolveHeaderRowConditionState(column).secondary
}

const getHeaderRowConditionInputPlaceholder = (column: ColumnDef, secondary = false): string => {
  const state = resolveHeaderRowConditionState(column)
  return secondary ? state.secondaryPlaceholder : state.primaryPlaceholder
}

const resolveSideBarConditionState = (column: ColumnDef) => {
  return resolveGridSideBarConditionFilterState({
    column,
    draftStateMap: sideBarConditionFilterStateMap.value,
    filterModel: filterModel.value
  })
}

const setSideBarConditionState = (field: string, state: SideBarConditionFilterState) => {
  sideBarConditionFilterStateMap.value = updateGridSideBarConditionFilterStateMap(
    sideBarConditionFilterStateMap.value,
    field,
    state
  )
}

const clearSideBarConditionState = (field: string) => {
  sideBarConditionFilterStateMap.value = clearGridSideBarConditionFilterStateMap(
    sideBarConditionFilterStateMap.value,
    field
  )
}

const getSideBarConditionOperatorValue = (column: ColumnDef): HeaderMenuConditionOperator => {
  return resolveSideBarConditionState(column).operator
}

const getSideBarConditionPrimaryInputValue = (column: ColumnDef): string => {
  return resolveSideBarConditionState(column).primary
}

const getSideBarConditionSecondaryInputValue = (column: ColumnDef): string => {
  return resolveSideBarConditionState(column).secondary
}

const getSideBarConditionInputPlaceholder = (column: ColumnDef, secondary = false): string => {
  const state = resolveSideBarConditionState(column)
  return secondary ? state.secondaryPlaceholder : state.primaryPlaceholder
}

const applySideBarConditionFilterNow = (column: ColumnDef, state: SideBarConditionFilterState) => {
  if (column.type === 'number') {
    handleColumnNumberFilter(column.field, state.primary, state.operator, state.secondary, true)
    return
  }
  if (column.type === 'date') {
    handleColumnDateFilter(column.field, state.primary, state.operator, state.secondary, true)
  }
}

const scheduleSideBarConditionFilterApply = (column: ColumnDef) => {
  const previous = sideBarConditionDebounceTimers.get(column.field)
  if (previous) {
    clearTimeout(previous)
  }

  const timer = setTimeout(() => {
    const state = resolveSideBarConditionState(column)
    applySideBarConditionFilterNow(column, state)
    sideBarConditionDebounceTimers.delete(column.field)
  }, COLUMN_FILTER_DEBOUNCE_MS)

  sideBarConditionDebounceTimers.set(column.field, timer)
}

const scheduleHeaderRowConditionFilterApply = (column: ColumnDef) => {
  const field = resolveHeaderRowConditionField(column)
  const resolvedColumn = resolveSourceColumnForFilter(column) || column
  const previous = columnFilterDebounceTimers.get(field)
  if (previous) {
    clearTimeout(previous)
  }

  const timer = setTimeout(() => {
    const state = resolveHeaderRowConditionState(column)
    applySideBarConditionFilterNow(resolvedColumn, state)
    columnFilterDebounceTimers.delete(field)
  }, COLUMN_FILTER_DEBOUNCE_MS)

  columnFilterDebounceTimers.set(field, timer)
}

const handleSideBarConditionOperatorChange = (column: ColumnDef, operatorValue: string) => {
  const nextState = resolveGridSideBarConditionOperatorChangeState(resolveSideBarConditionState(column), operatorValue)
  setSideBarConditionState(column.field, nextState)
  scheduleSideBarConditionFilterApply(column)
}

const handleSideBarConditionPrimaryInput = (column: ColumnDef, value: string) => {
  setSideBarConditionState(
    column.field,
    resolveGridSideBarConditionPrimaryInputState(resolveSideBarConditionState(column), value)
  )
  scheduleSideBarConditionFilterApply(column)
}

const handleSideBarConditionSecondaryInput = (column: ColumnDef, value: string) => {
  setSideBarConditionState(
    column.field,
    resolveGridSideBarConditionSecondaryInputState(resolveSideBarConditionState(column), value)
  )
  scheduleSideBarConditionFilterApply(column)
}

const handleHeaderRowConditionOperatorChange = (column: ColumnDef, operatorValue: string) => {
  const nextState = resolveGridSideBarConditionOperatorChangeState(resolveHeaderRowConditionState(column), operatorValue)
  setHeaderRowConditionState(resolveHeaderRowConditionField(column), nextState)
  scheduleHeaderRowConditionFilterApply(column)
}

const handleHeaderRowConditionPrimaryInput = (column: ColumnDef, value: string) => {
  setHeaderRowConditionState(
    resolveHeaderRowConditionField(column),
    resolveGridSideBarConditionPrimaryInputState(resolveHeaderRowConditionState(column), value)
  )
  scheduleHeaderRowConditionFilterApply(column)
}

const handleHeaderRowConditionSecondaryInput = (column: ColumnDef, value: string) => {
  setHeaderRowConditionState(
    resolveHeaderRowConditionField(column),
    resolveGridSideBarConditionSecondaryInputState(resolveHeaderRowConditionState(column), value)
  )
  scheduleHeaderRowConditionFilterApply(column)
}

const headerMenuServerFullSetFilterLoading = computed(() => {
  const column = currentHeaderMenuColumn.value
  return isGridHeaderMenuServerSetFilterLoading({
    column,
    showSetFilter: showHeaderMenuSetFilter.value,
    source: headerMenuSetFilterSource.value,
    loadingField: headerMenuServerFullSetFilterLoadingField.value
  })
})

const advancedFilterActiveSummary = computed(() => {
  return getGridAdvancedFilterActiveSummary(advancedFilterModel.value)
})

const advancedFilterAvailableColumns = computed(() => {
  return getGridAdvancedFilterAvailableColumns(visibleColumns.value, column => !isStructuralColumn(column))
})

const resetAdvancedFilterDraft = () => {
  advancedFilterDraft.value = createGridAdvancedFilterDraftState({
    model: advancedFilterModel.value,
    columns: advancedFilterAvailableColumns.value
  })
}

const setAdvancedFilterModelInternal = (model: GridAdvancedFilterModel) => {
  advancedFilterModel.value = cloneAdvancedFilterModel(model)
  sortedRowsState.value = null
  currentPage.value = 1
}

const applyAdvancedFilterDraft = () => {
  const nextModel = appendGridAdvancedFilterDraftCondition(
    advancedFilterModel.value,
    advancedFilterDraft.value
  )
  if (nextModel === advancedFilterModel.value) {
    return
  }

  setAdvancedFilterModelInternal(nextModel)
  resetAdvancedFilterDraft()
}

const clearAdvancedFilter = () => {
  setAdvancedFilterModelInternal(null)
  resetAdvancedFilterDraft()
}

const removeAdvancedFilterCondition = (index: number) => {
  setAdvancedFilterModelInternal(removeGridAdvancedFilterConditionAt(advancedFilterModel.value, index))
}

const advancedFilterOperatorLabelMap = new Map<string, string>(
  GRID_ADVANCED_FILTER_OPERATOR_OPTIONS.map(option => [option.value, option.label])
)

const formatAdvancedFilterNodeLabel = (node: any): string => {
  if (!node || typeof node !== 'object') {
    return ''
  }
  if ('conditions' in node && Array.isArray(node.conditions)) {
    return `${String(node.relation || 'and').toUpperCase()} (${node.conditions.length})`
  }
  const columnLabel = getColumnLabel(String(node.field || ''))
  const opLabel = advancedFilterOperatorLabelMap.get(String(node.operator || '')) || String(node.operator || '')
  if (node.operator === 'blank' || node.operator === 'notBlank') {
    return `${columnLabel} ${opLabel}`
  }
  if (node.operator === 'between') {
    return `${columnLabel} ${opLabel} ${String(node.value ?? '')} ~ ${String(node.valueTo ?? '')}`
  }
  const formattedVal = Array.isArray(node.value) ? node.value.join(', ') : String(node.value ?? '')
  return `${columnLabel} ${opLabel} ${formattedVal}`
}

const loadServerFullSetFilterOptions = async (field: string) => {
  if (!field || props.rowModelType !== 'server' || !props.serverDatasource?.getSetFilterValues) {
    return
  }

  if (headerMenuServerFullSetFilterOptions.value[field]) {
    return
  }

  headerMenuServerFullSetFilterLoadingField.value = field
  try {
  const requestFilterModel = cloneFilterModelItems(filterModel.value)
      .filter(item => item.field !== field)
    const result = await props.serverDatasource.getSetFilterValues({
      field,
      filterModel: requestFilterModel,
      quickFilterText: quickFilterAppliedText.value
    })
    const normalizedResult = Array.isArray(result) ? result : []
    const options = buildGridHeaderMenuSetFilterOptionsFromItems(normalizedResult)
    headerMenuServerFullSetFilterOptions.value = {
      ...headerMenuServerFullSetFilterOptions.value,
      [field]: options
    }

    if (headerMenu.value.visible && headerMenu.value.field === field && headerMenuSetFilterSource.value === 'full') {
      const selectedFromModel = getSetFilterValueSet(field)
      headerMenuSetFilterSelection.value = resolveGridHeaderMenuSetFilterSelection({
        optionValues: options.map(option => option.value),
        selectedFromModel
      })
    }
  } catch {
    if (!headerMenuServerFullSetFilterOptions.value[field]) {
      headerMenuServerFullSetFilterOptions.value = {
        ...headerMenuServerFullSetFilterOptions.value,
        [field]: []
      }
    }
  } finally {
    if (headerMenuServerFullSetFilterLoadingField.value === field) {
      headerMenuServerFullSetFilterLoadingField.value = ''
    }
  }
}

const getHeaderMenuConditionInputPlaceholder = (column: ColumnDef, secondary = false): string => {
  return getGridHeaderMenuConditionInputPlaceholder(column.type, headerMenuConditionOperator.value, secondary)
}

const getSetFilterRowsBySource = (source: HeaderMenuSetFilterSource): any[] => {
  if (props.rowModelType === 'server') {
    return getLoadedServerRows()
  }

  const field = currentHeaderMenuColumn.value?.field || ''
  const rows = field
    ? applyFilters(localRows.value, removeFilterModelItemsByField(filterModel.value, field))
    : localRows.value
  const quickFilterFields = visibleColumns.value.map((col: ColumnDef) => col.field)
  return applyQuickFilter(rows, quickFilterFields, quickFilterAppliedText.value)
    .filter(row => !isSyntheticRowData(row) && !isLoadingRowData(row))
}

const getSetFilterOptionsBySource = (field: string, source: HeaderMenuSetFilterSource): SetFilterOption[] => {
  return buildGridHeaderMenuSetFilterOptionsFromRows(getSetFilterRowsBySource(source), field)
}

const getDistinctColumnValues = (
  field: string,
  source: HeaderMenuSetFilterSource = headerMenuSetFilterSource.value
): string[] => {
  return getGridHeaderMenuSetFilterOptionValues(getSetFilterOptionsBySource(field, source))
}

const formatSetFilterOptionLabel = (value: string): string => {
  return formatGridHeaderMenuSetFilterOptionLabel(value)
}

const getSetFilterValueSet = (field: string): Set<string> | null => {
  return getGridHeaderMenuSetFilterValueSet({
    field,
    filterModel: filterModel.value
  })
}

const showHeaderMenuSetFilter = computed(() => {
  return canShowGridHeaderMenuSetFilter(currentHeaderMenuColumn.value)
})

const showHeaderMenuSetFilterSourceSwitch = computed(() => {
  return canShowGridHeaderMenuSetFilterSourceSwitch(showHeaderMenuSetFilter.value, props.rowModelType)
})

const showHeaderMenuFilterTab = computed(() => {
  return canShowGridHeaderMenuFilterTab(currentHeaderMenuColumn.value, isHeaderMenuGroupTreeTarget.value)
})

const showHeaderMenuFilterSubTabs = computed(() => {
  return canShowGridHeaderMenuFilterSubTabs(showHeaderMenuFilterTab.value, showHeaderMenuSetFilter.value)
})

const showHeaderMenuAggregateTab = computed(() => {
  return canShowGridHeaderMenuAggregateTab(currentHeaderMenuColumn.value, isHeaderMenuGroupTreeTarget.value)
})

const showHeaderMenuActionsTab = computed(() => {
  return canShowGridHeaderMenuActionsTab(currentHeaderMenuColumn.value)
})

const getAggregateFormulaVariableItems = (column: ColumnDef | null | undefined) => {
  return buildAggregateFormulaVariableItems(localColumns.value, column, getColumnDisplayLabel)
}

const aggregateFormulaQuickInsertItems = GRID_AGGREGATE_FORMULA_QUICK_INSERT_ITEMS

const getAggregateOptionHint = (column: ColumnDef | null | undefined) => {
  const options = getColumnAggregateOptions(column)
    .filter(option => !!option.value)
    .map(option => option.label)
  const columnKind = isNumericAggregateColumn(column) ? '数值列' : '非数值列'
  return `${columnKind} · 默认：${options.join(' / ')}`
}

const headerMenuAggregateOptions = computed(() => {
  return getColumnAggregateOptions(currentHeaderMenuColumn.value)
})

const headerMenuAggregateFormulaVariableItems = computed(() => {
  return getAggregateFormulaVariableItems(currentHeaderMenuColumn.value)
})

const getAggregateFormulaPreviewState = (field: string) => {
  return buildAggregateFormulaPreviewState({
    columns: localColumns.value,
    field,
    rows: pinnedBottomRows.value,
    rowModelType: props.rowModelType
  })
}

const currentHeaderMenuAggregateFormulaPreviewState = computed(() => {
  return getAggregateFormulaPreviewState(currentHeaderMenuColumn.value?.field || '')
})

const sidePanelTitle = computed(() => {
  return getGridSidePanelTitle(activeSidePanel.value)
})

const groupingUnavailableText = computed(() => {
  return getGridGroupingUnavailableText({
    treeData: props.treeData,
    masterDetail: props.masterDetail,
    rowModelType: props.rowModelType
  })
})

const headerMenuSetFilterOptions = computed(() => {
  const column = currentHeaderMenuColumn.value
  if (!column || !showHeaderMenuSetFilter.value) {
    return []
  }

  if (props.rowModelType === 'server' && headerMenuSetFilterSource.value === 'full') {
    const cached = headerMenuServerFullSetFilterOptions.value[column.field]
    if (cached) {
      return cached
    }
  }

  return getSetFilterOptionsBySource(column.field, headerMenuSetFilterSource.value)
})

const headerMenuVisibleSetFilterOptions = computed(() => {
  return filterGridHeaderMenuSetFilterOptions(headerMenuSetFilterOptions.value, headerMenuSetFilterSearch.value)
})

const headerMenuSetFilterAllChecked = computed(() => {
  return isGridHeaderMenuSetFilterAllChecked(
    headerMenuVisibleSetFilterOptions.value,
    headerMenuSetFilterSelection.value
  )
})

const headerMenuSetFilterSelectionCount = computed(() => headerMenuSetFilterSelection.value.size)

const headerMenuNumberRange = computed(() => {
  const column = currentHeaderMenuColumn.value
  if (!column || column.type !== 'number' || props.rowModelType === 'server') {
    return null
  }

  const rows = applyQuickFilter(
    applyFilters(localRows.value, removeFilterModelItemsByField(filterModel.value, column.field)),
    visibleColumns.value.map((item: ColumnDef) => item.field),
    quickFilterAppliedText.value
  )
  return getGridHeaderMenuNumberRangeFromRows({ rows, field: column.field })
})

const headerMenuNumberRangeStep = computed(() => {
  return getGridHeaderMenuNumberRangeStep(headerMenuNumberRange.value)
})

const headerMenuNumberRangeFromValue = computed(() => {
  return getGridHeaderMenuNumberRangeEdgeValue(headerMenuNumberRange.value, headerMenuFilterInput.value, 'from')
})

const headerMenuNumberRangeToValue = computed(() => {
  return getGridHeaderMenuNumberRangeEdgeValue(headerMenuNumberRange.value, headerMenuFilterInputSecondary.value, 'to')
})

const showPinnedBottomTotals = computed(() => {
  return canShowPinnedBottomTotals(visibleColumns.value, isSpecialColumn)
})

const activeSummaryFields = computed(() => {
  return buildActiveSummaryFields(visibleColumns.value, isSpecialColumn)
})

const pinnedBottomRows = computed(() => {
  if (props.rowModelType === 'server') {
    return getLoadedServerRows()
  }

  return processedRows.value.filter(row => !isSyntheticRowData(row) && !isLoadingRowData(row))
})

const pinnedBottomLoadedRowCount = computed(() => pinnedBottomRows.value.length)
const serverPinnedBottomHasPartialData = computed(() => {
  return hasPartialGridServerPinnedBottomData({
    rowModelType: props.rowModelType,
    totalRowCount: serverRowCount.value,
    loadedRowCount: pinnedBottomLoadedRowCount.value
  })
})

const hasServerSummaryValues = computed(() => {
  return hasGridServerSummaryValues(serverSummaryValues.value)
})

const serverAggregationHint = computed(() => {
  return getGridServerAggregationHint({
    rowModelType: props.rowModelType,
    showPinnedBottomTotals: showPinnedBottomTotals.value,
    hasServerSummaryValues: hasServerSummaryValues.value,
    serverSummaryScope: serverSummaryScope.value,
    loadedRowCount: pinnedBottomLoadedRowCount.value,
    totalRowCount: serverRowCount.value
  })
})

const pinnedBottomValueMap = computed<Record<string, string | number>>(() => {
  return buildPinnedBottomAggregateValueMap({
    columns: visibleColumns.value,
    rows: pinnedBottomRows.value,
    rowModelType: props.rowModelType,
    serverSummaryValues: serverSummaryValues.value,
    serverSummaryScope: serverSummaryScope.value,
    serverRowCount: serverRowCount.value,
    loadedRowCount: pinnedBottomLoadedRowCount.value,
    hasPartialServerData: serverPinnedBottomHasPartialData.value
  })
})

const getColumnLabel = (field: string) => {
  return getColumnLabelFromColumns(localColumns.value, field)
}

const getGroupingMenuFieldLabel = (field: string | null | undefined) => {
  return getGroupingMenuFieldLabelFromColumns(localColumns.value, field)
}

const getColumnDisplayLabel = (column: ColumnDef) => {
  return getColumnDisplayLabelFromColumns(column)
}

const getGroupRowValueForField = (row: GroupRow | any, field: string) => {
  return getGroupRowValueForFieldFromState(row, field)
}

const resolveContextMenuGroupField = () => {
  return resolveContextMenuGroupFieldFromState({
    column: contextMenuTargetColumn.value,
    field: contextMenu.value.field,
    rowGroupFields: rowGroupFields.value,
    activeGroupTreeField: activeGroupTreeField.value
  })
}

const getAggregateFormulaError = (column: ColumnDef) => {
  return getAggregateFormulaErrorFromColumns(localColumns.value, column)
}

const findMatchKeySet = computed(() => {
  return buildGridFindMatchKeySet(findMatches.value)
})

const activeFindMatchKey = computed(() => {
  return getActiveGridFindMatchKey(activeFindMatch.value)
})

const activeGroupTreeField = computed(() => {
  if (pivotFields.value.length > 0) {
    return ''
  }
  if (props.treeData || rowGroupFields.value.length === 0) {
    return ''
  }
  return String(rowGroupFields.value[0] || '')
})

const isPivotMode = computed(() => {
  return canUseClientPivot.value && pivotFields.value.length > 0
})

const pivotResult = computed<PivotResult>((): PivotResult => {
  return buildGridPivotRuntimeResult({
    pivotMode: isPivotMode.value,
    rows: baseClientRows.value,
    rowGroupFields: rowGroupFields.value,
    pivotFields: pivotFields.value,
    baseColumns: localColumns.value
  })
})

const pivotResultColumns = computed<ColumnDef[]>((): ColumnDef[] => pivotResult.value.columns)

const rowNumberWidthBaseCount = computed(() => {
  return getGridRowNumberWidthBaseCount({
    rowModelType: props.rowModelType,
    serverRowCount: serverRowCount.value,
    rows: localRows.value,
    isExcludedRow: row => isSyntheticRowData(row) || isLoadingRowData(row)
  })
})

const rowNumberColumnWidth = computed(() => {
  return getGridRowNumberColumnWidth(rowNumberWidthBaseCount.value, {
    showDragHandle: resolvedRowDragOptions.value.showHandle
  })
})

const rowNumberColumn = computed<ColumnDef | null>(() => {
  return createGridRowNumberColumn(!!props.showRowNumbers, rowNumberColumnWidth.value)
})

const treeToggleColumn = computed<ColumnDef | null>(() => {
  return createGridTreeToggleColumn(!!props.treeData)
})

const detailToggleColumn = computed<ColumnDef | null>(() => {
  return createGridDetailToggleColumn(!!props.masterDetail)
})

const selectionColumn = computed<ColumnDef | null>(() => {
  return createGridSelectionColumn(props.rowSelection)
})

const groupTreeColumn = computed<ColumnDef | null>(() => {
  const field = activeGroupTreeField.value
  return createGridGroupTreeColumn({
    activeGroupTreeField: field,
    sourceColumn: localColumns.value.find(column => column.field === field),
    pivotMode: isPivotMode.value
  })
})

const visibleDataColumns = computed<ColumnDef[]>((): ColumnDef[] => {
  return getGridVisibleDataColumns(isPivotMode.value, pivotResultColumns.value, localColumns.value)
})

const visibleColumns = computed<ColumnDef[]>((): ColumnDef[] => {
  return buildGridVisibleColumns({
    selectionColumn: selectionColumn.value,
    treeToggleColumn: treeToggleColumn.value,
    detailToggleColumn: detailToggleColumn.value,
    rowNumberColumn: rowNumberColumn.value,
    groupTreeColumn: groupTreeColumn.value,
    dataColumns: visibleDataColumns.value,
    activeGroupTreeField: activeGroupTreeField.value
  })
})

const getColumnWidth = (column: ColumnDef) => {
  return getGridColumnBaseWidth(column, rowNumberColumnWidth.value)
}

const baseColumnPartition = computed(() => partitionGridColumns(visibleColumns.value))
const baseCenterColumns = computed(() => baseColumnPartition.value.centerColumns)
const baseRenderColumns = computed(() => baseColumnPartition.value.renderColumns)

const baseTotalTableWidth = computed(() => {
  return getGridBaseTotalTableWidth(baseRenderColumns.value, getColumnWidth)
})

const autoFillColumnField = computed(() => {
  return getGridAutoFillColumnField(baseCenterColumns.value)
})

const autoFillColumnExtraWidth = computed(() => {
  return getGridAutoFillColumnExtraWidth(
    autoFillColumnField.value,
    bodyClientWidthRef.value,
    baseTotalTableWidth.value
  )
})

const COLUMN_VIRTUALIZATION_THRESHOLD = 48

const columnVirtualEnabled = computed(() => {
  return canUseGridColumnVirtualization(
    baseCenterColumns.value.length,
    !!columnResizeState.value,
    COLUMN_VIRTUALIZATION_THRESHOLD
  )
})

const getRenderColumnWidth = (column: ColumnDef) => {
  const width = getColumnWidth(column)
  return getGridRenderColumnWidth(
    column,
    width,
    autoFillColumnField.value,
    autoFillColumnExtraWidth.value
  )
}

const staticColumnLayout = computed(() => {
  const {
    pinnedLeftColumns,
    centerColumns,
    pinnedRightColumns,
    renderColumns
  } = baseColumnPartition.value

  const centerPrefixWidths = buildGridColumnPrefixWidths(centerColumns, getRenderColumnWidth)
  let leftPinnedTotalWidth = 0
  for (let i = 0; i < pinnedLeftColumns.length; i += 1) {
    leftPinnedTotalWidth += getRenderColumnWidth(pinnedLeftColumns[i])
  }
  let rightPinnedTotalWidth = 0
  for (let i = 0; i < pinnedRightColumns.length; i += 1) {
    rightPinnedTotalWidth += getRenderColumnWidth(pinnedRightColumns[i])
  }

  const centerTotalWidth = centerPrefixWidths[centerPrefixWidths.length - 1] || 0
  const estimatedTotalTableWidth = Math.max(
    leftPinnedTotalWidth + centerTotalWidth + rightPinnedTotalWidth,
    bodyClientWidthRef.value
  )
  const centerViewportWidth = Math.max(
    120,
    (bodyClientWidthRef.value || estimatedTotalTableWidth) - leftPinnedTotalWidth - rightPinnedTotalWidth
  )
  const pinnedLeftOffsetMap = buildGridColumnOffsetMap(pinnedLeftColumns, getRenderColumnWidth, 'left')
  const pinnedRightOffsetMap = buildGridColumnOffsetMap(pinnedRightColumns, getRenderColumnWidth, 'right')

  const styleMaps: Record<'headerMain' | 'headerFilter' | 'cell' | 'footer', Map<string, Record<string, string | number | undefined>>> = {
    headerMain: new Map(),
    headerFilter: new Map(),
    cell: new Map(),
    footer: new Map()
  }
  const sections: Array<'headerMain' | 'headerFilter' | 'cell' | 'footer'> = ['headerMain', 'headerFilter', 'cell', 'footer']
  for (let i = 0; i < renderColumns.length; i += 1) {
    const column = renderColumns[i]
    const key = column.kind === 'groupTree' ? `__group_tree__:${column.field}` : column.field
    const width = getRenderColumnWidth(column)
    const fakeItem: VirtualRenderColumnItem = { key, column, width }
    for (let s = 0; s < sections.length; s += 1) {
      const section = sections[s]
      styleMaps[section].set(
        key,
        buildGridRenderColumnStyle({
          item: fakeItem,
          section,
          getColumnWidth: getRenderColumnWidth,
          pinnedLeftOffsetMap,
          pinnedRightOffsetMap
        })
      )
    }
  }

  return {
    pinnedLeftColumns,
    centerColumns,
    pinnedRightColumns,
    renderColumns,
    centerPrefixWidths,
    leftPinnedTotalWidth,
    rightPinnedTotalWidth,
    centerViewportWidth,
    estimatedTotalTableWidth,
    pinnedLeftOffsetMap,
    pinnedRightOffsetMap,
    styleMaps
  }
})

const horizontalColumnWindow = computed(() => {
  const layout = staticColumnLayout.value
  const range = getGridColumnVirtualRange(
    layout.centerColumns.length,
    layout.centerPrefixWidths,
    virtualScrollLeft.value,
    layout.centerViewportWidth,
    HORIZONTAL_BUFFER_PX,
    columnVirtualEnabled.value
  )
  const centerVisibleColumns = columnVirtualEnabled.value
    ? layout.centerColumns.slice(range.visibleStartIndex, range.visibleEndIndex)
    : layout.centerColumns
  const centerViewportColumns = columnVirtualEnabled.value
    ? layout.centerColumns.slice(range.viewportStartIndex, range.viewportEndIndex)
    : layout.centerColumns

  return {
    centerViewportColumnFieldSet: new Set(centerViewportColumns.map(column => column.field)),
    virtualRenderColumns: buildGridVirtualRenderColumns(
      layout.pinnedLeftColumns,
      centerVisibleColumns,
      layout.pinnedRightColumns,
      range.paddingLeft,
      range.paddingRight,
      getRenderColumnWidth
    )
  }
})

const pinnedLeftColumns = computed(() => staticColumnLayout.value.pinnedLeftColumns)
const centerColumns = computed(() => staticColumnLayout.value.centerColumns)
const pinnedRightColumns = computed(() => staticColumnLayout.value.pinnedRightColumns)
const renderColumns = computed(() => staticColumnLayout.value.renderColumns)

const measureAutoColumnWidth = (field: string): number => {
  const column = localColumns.value.find(item => item.field === field)
  if (!column) {
    return 120
  }

  const rows = pinnedBottomRows.value.length > 0 ? pinnedBottomRows.value : processedRows.value
  return measureGridAutoColumnWidth({
    column,
    rows,
    formatCell,
    isExcludedRow: row => isSyntheticRowData(row) || isLoadingRowData(row)
  })
}

const autoSizeColumn = (field: string) => {
  localColumns.value = updateGridAutoColumnWidth(localColumns.value, field, measureAutoColumnWidth)
  emitColumnLayout()
}

const autoSizeAllColumns = () => {
  localColumns.value = updateAllGridAutoColumnWidths(localColumns.value, measureAutoColumnWidth)
  emitColumnLayout()
}

const pinnedLeftOffsetMap = computed(() => staticColumnLayout.value.pinnedLeftOffsetMap)
const centerPrefixWidths = computed(() => staticColumnLayout.value.centerPrefixWidths)
const leftPinnedTotalWidth = computed(() => staticColumnLayout.value.leftPinnedTotalWidth)
const rightPinnedTotalWidth = computed(() => staticColumnLayout.value.rightPinnedTotalWidth)
const centerViewportWidth = computed(() => staticColumnLayout.value.centerViewportWidth)
const centerViewportColumnFieldSet = computed(() => horizontalColumnWindow.value.centerViewportColumnFieldSet)
const virtualRenderColumns = computed<VirtualRenderColumnItem[]>(() => horizontalColumnWindow.value.virtualRenderColumns)

const headerGroupDepth = computed(() => {
  return getGridHeaderGroupDepth(renderColumns.value)
})

const headerGroupRows = computed<HeaderGroupCell[][]>(() => {
  return buildGridHeaderGroupRows(virtualRenderColumns.value, headerGroupDepth.value)
})

const exportHeaderGroupRows = computed<HeaderGroupExportCell[][]>(() => {
  return buildGridHeaderGroupExportRows(visibleColumns.value)
})

const estimatedTotalTableWidth = computed(() => {
  return staticColumnLayout.value.estimatedTotalTableWidth
})

const tableSizeStyle = computed(() => {
  return buildGridTableSizeStyle(
    estimatedTotalTableWidth.value,
    baseTotalTableWidth.value,
    bodyClientWidthRef.value
  )
})

const pinnedRightOffsetMap = computed(() => {
  return staticColumnLayout.value.pinnedRightOffsetMap
})

const canRenderDetailToggle = (row: any) => {
  return canRenderMasterDetailToggle(
    row,
    props.masterDetail,
    row => isSyntheticRowData(row) || isLoadingRowData(row)
  )
}
const isClientGroupingSelectionEnabled = computed(() => {
  return props.rowModelType !== 'server' && !props.treeData && rowGroupFields.value.length > 0
})
const canUseClientRowDragSort = computed(() => {
  return canUseManagedClientRowDrag({
    enabled: resolvedRowDragOptions.value.enabled,
    managed: resolvedRowDragOptions.value.managed,
    rowModelType: props.rowModelType,
    treeData: props.treeData,
    masterDetail: props.masterDetail,
    grouped: rowGroupFields.value.length > 0,
    sorted: sortModel.value.length > 0,
    filtered: filterModel.value.length > 0
      || !!advancedFilterModel.value
      || String(quickFilterAppliedText.value || '').trim().length > 0,
    paginated: pagination.value.enabled
  })
})
const getGroupLeafRowIds = (row: GroupRow | any): Array<string | number> => {
  return getGridGroupLeafRowIds(row, isClientGroupingSelectionEnabled.value)
}
const canRenderRowDragHandle = (row: any) => {
  return resolvedRowDragOptions.value.showHandle && canUseClientRowDragSort.value && isSelectableLeafRow(row)
}
const isServerRowSelectionChecked = (rowId: string | number) => {
  return isGridServerRowSelected(
    rowId,
    selectedRowIdSet.value,
    serverSelectAllActive.value,
    serverDeselectedRowIdSet.value
  )
}
const isRowSelectionChecked = (row: any, rowId: string | number) => {
  return isGridRowSelectionChecked({
    row,
    rowId,
    rowModelType: props.rowModelType,
    selectedRowIdSet: selectedRowIdSet.value,
    isGroupRow: isGroupRowData,
    getGroupSelectionChecked: isGroupRowSelectionChecked,
    isServerRowSelected: isServerRowSelectionChecked
  })
}
const isRowVisualSelectionActive = (row: any, rowId: string | number) => {
  return isGridRowVisualSelectionActive({
    row,
    rowId,
    rowModelType: props.rowModelType,
    selectedRowIdSet: selectedRowIdSet.value,
    isGroupRow: isGroupRowData,
    getGroupSelectionChecked: isGroupRowSelectionChecked,
    isServerRowSelected: isServerRowSelectionChecked
  })
}
const getSelectedRowCount = () => {
  if (props.rowModelType !== 'server') {
    return clientSelectedRows.value.length
  }
  return getGridSelectedRowCount({
    rowModelType: props.rowModelType,
    displayedRowCount: statusDisplayedRows.value,
    selectedRows: [],
    selectedRowIdSet: selectedRowIdSet.value,
    serverSelectAllActive: serverSelectAllActive.value,
    serverDeselectedRowIdSet: serverDeselectedRowIdSet.value
  })
}
const shouldRenderSelectionCheckbox = (row: any) => {
  return shouldRenderGridSelectionCheckbox({
    row,
    clientGroupingSelectionEnabled: isClientGroupingSelectionEnabled.value,
    isLoadingRow: isLoadingRowData,
    isGroupRow: isGroupRowData,
    isSelectableLeafRow
  })
}
const getGroupRowSelectionState = (row: GroupRow | any) => {
  const leafRowIds = getGroupLeafRowIds(row)
  return getGridGroupRowSelectionState(leafRowIds, selectedRowIdSet.value)
}
const isGroupRowSelectionChecked = (row: GroupRow | any) => {
  return getGroupRowSelectionState(row).checked
}
const isGroupRowSelectionIndeterminate = (row: GroupRow | any) => {
  return getGroupRowSelectionState(row).indeterminate
}

const initializeTreeExpansion = (rows: any[]) => {
  if (!props.treeData) {
    expandedTreeRowIds.value = new Set()
    return
  }

  if (props.treeExpandDefault !== false) {
    expandedTreeRowIds.value = collectTreeExpandableRowIds(rows, {
      childrenField: props.treeChildrenField,
      getRowId: resolveRowId
    })
    return
  }

  expandedTreeRowIds.value = new Set()
}

const resetServerViewport = () => {
  virtualScrollTop.value = 0
  virtualScrollLeft.value = 0
  lastBodyScrollTop = 0
  lastBodyScrollLeft = 0
  if (headerViewportRef.value) {
    headerViewportRef.value.scrollLeft = 0
  }
  if (bodyRef.value) {
    bodyRef.value.scrollTop = 0
    bodyRef.value.scrollLeft = 0
  }
}

const syncHeaderScrollLeft = (scrollLeft: number) => {
  const header = headerViewportRef.value
  if (!header) {
    return
  }
  if (Math.abs(header.scrollLeft - scrollLeft) <= 1) {
    return
  }
  syncingHeaderFromBody = true
  header.scrollLeft = scrollLeft
  if (headerScrollFrameId !== null) {
    cancelAnimationFrame(headerScrollFrameId)
  }
  headerScrollFrameId = requestAnimationFrame(() => {
    headerScrollFrameId = null
    syncingHeaderFromBody = false
  })
}

const syncBodyScrollLeft = (scrollLeft: number) => {
  const body = bodyRef.value
  if (!body) {
    return
  }
  if (Math.abs(body.scrollLeft - scrollLeft) <= 1) {
    return
  }
  syncingBodyFromHeader = true
  markCellRendererScrollActive()
  body.scrollLeft = scrollLeft
  handleBodyScroll(new Event('scroll'))
  requestAnimationFrame(() => {
    syncingBodyFromHeader = false
  })
}

const clampBodyScrollPosition = () => {
  const body = bodyRef.value
  if (!body) {
    return
  }

  const maxScrollTop = Math.max(0, body.scrollHeight - body.clientHeight)
  const maxScrollLeft = Math.max(0, body.scrollWidth - body.clientWidth)
  const nextScrollTop = Math.max(0, Math.min(maxScrollTop, Math.round(body.scrollTop)))
  const nextScrollLeft = Math.max(0, Math.min(maxScrollLeft, Math.round(body.scrollLeft)))

  if (body.scrollTop !== nextScrollTop) {
    body.scrollTop = nextScrollTop
  }
  if (body.scrollLeft !== nextScrollLeft) {
    body.scrollLeft = nextScrollLeft
  }

  lastBodyScrollTop = nextScrollTop
  lastBodyScrollLeft = nextScrollLeft

  if (virtualEnabled.value && virtualScrollTop.value !== nextScrollTop) {
    virtualScrollTop.value = nextScrollTop
  }
  if (columnVirtualEnabled.value && virtualScrollLeft.value !== nextScrollLeft) {
    virtualScrollLeft.value = nextScrollLeft
  }

  syncHeaderScrollLeft(nextScrollLeft)
  scheduleMeasureVerticalScrollbarWidth()
}

const scheduleClampBodyScrollPosition = () => {
  if (clampScrollFrameId !== null) {
    return
  }

  clampScrollFrameId = requestAnimationFrame(() => {
    clampScrollFrameId = null
    clampBodyScrollPosition()
  })
}

const clearCellRendererScrollIdleState = () => {
  if (cellRendererScrollIdleTimer) {
    clearTimeout(cellRendererScrollIdleTimer)
    cellRendererScrollIdleTimer = null
  }
}

const markCellRendererScrollActive = () => {
  if (props.deferCellRenderersOnScroll === false) {
    return
  }

  cellRendererScrollActive.value = true
  clearCellRendererScrollIdleState()
  cellRendererScrollIdleTimer = setTimeout(() => {
    cellRendererScrollIdleTimer = null
    cellRendererScrollActive.value = false
  }, CELL_RENDERER_SCROLL_IDLE_MS)
}

let lastEmittedRowsSnapshot: any[] | null = null

const getCurrentRowsSnapshot = () => {
  return props.rowModelType === 'server'
    ? cloneGridRows(getLoadedServerRows())
    : cloneGridRows(localRows.value)
}

const emitClientRowsUpdate = () => {
  const snapshot = cloneGridRows(localRows.value)
  lastEmittedRowsSnapshot = snapshot
  emit('updateRows', snapshot)
}

const emitCurrentRowsUpdate = () => {
  const snapshot = getCurrentRowsSnapshot()
  if (props.rowModelType !== 'server') {
    lastEmittedRowsSnapshot = snapshot
  }
  emit('updateRows', snapshot)
}

let prevPipelineColsSig = ''
let prevPipelineColsValue: ColumnDef[] = []
const pipelineColumns = computed<ColumnDef[]>(() => {
  const cols = localColumns.value
  let sig = ''
  const visible: ColumnDef[] = []
  for (let i = 0; i < cols.length; i += 1) {
    const c = cols[i]
    if (c.hide) {
      continue
    }
    visible.push(c)
    sig += `${c.field}\u0001${c.kind || ''}\u0001${c.type || ''}\u0001${c.sortable === false ? '0' : '1'}\u0001${c.aggFunc || ''}\u0001${c.aggFormula || ''}\u0002`
  }
  if (sig === prevPipelineColsSig) {
    return prevPipelineColsValue
  }
  prevPipelineColsSig = sig
  prevPipelineColsValue = visible
  return visible
})

let prevStructureColsSig = ''
let prevStructureColsValue: ColumnDef[] = []
const pipelineStructureColumns = computed<ColumnDef[]>(() => {
  const cols = localColumns.value
  let sig = ''
  for (let i = 0; i < cols.length; i += 1) {
    const c = cols[i]
    sig += `${c.field}\u0001${c.type || ''}\u0001${c.aggFunc || ''}\u0001${c.aggFormula || ''}\u0002`
  }
  if (sig === prevStructureColsSig) {
    return prevStructureColsValue
  }
  prevStructureColsSig = sig
  prevStructureColsValue = cols
  return cols
})

const baseClientRows = computed<any[]>((): any[] => {
  if (props.rowModelType === 'server') {
    return localRows.value
  }

  return resolveClientSortedRows({
    rows: quickFilteredClientRows.value,
    columns: pipelineColumns.value,
    sortModel: sortModel.value,
    useWorkerSort: shouldUseSortWorker.value && !sortWorkerState.value.fallback,
    workerRows: sortedRowsState.value
  })
})

const quickFilteredClientRows = computed<any[]>((): any[] => {
  if (props.rowModelType === 'server') {
    return []
  }

  const fields = getClientPipelineQuickFilterFields(pipelineColumns.value)
  if (props.treeData) {
    return filterTreeRows(localRows.value, {
      childrenField: props.treeChildrenField,
      expandedKeys: expandedTreeRowIds.value,
      getRowId: resolveRowId,
      filterModel: filterModel.value,
      advancedFilterModel: advancedFilterModel.value,
      quickFilterFields: fields,
      quickFilterText: quickFilterAppliedText.value
    })
  }

  return runClientFilterPipeline({
    rows: localRows.value,
    columns: pipelineColumns.value,
    filterModel: filterModel.value,
    advancedFilterModel: advancedFilterModel.value,
    quickFilterText: quickFilterAppliedText.value
  })
})

const hasActiveClientTreeFilter = computed(() => {
  return props.treeData && hasActiveClientPipelineFilter(
    filterModel.value,
    advancedFilterModel.value,
    quickFilterAppliedText.value
  )
})

const effectiveTreeExpandedRowIds = computed(() => {
  return resolveEffectiveTreeExpandedRowIds({
    rows: quickFilteredClientRows.value,
    expandedRowIds: expandedTreeRowIds.value,
    activeFilter: hasActiveClientTreeFilter.value,
    childrenField: props.treeChildrenField,
    getRowId: resolveRowId
  })
})

const processedClientRows = computed(() => {
  return runClientRowStructurePipeline({
    rows: baseClientRows.value,
    treeData: props.treeData,
    treeChildrenField: props.treeChildrenField,
    treeExpandedRowIds: effectiveTreeExpandedRowIds.value,
    masterDetail: props.masterDetail,
    expandedDetailRowIds: expandedDetailRowIds.value,
    detailField: props.detailField,
    detailRowHeight: props.detailRowHeight,
    renderedDetailRowIds: renderedDetailRowIds.value,
    rowGroupFields: rowGroupFields.value,
    groupIncludeFooter: props.groupIncludeFooter,
    collapsedGroupKeys: collapsedGroupKeys.value,
    columns: pipelineStructureColumns.value,
    evaluateCustomAggregate: evaluateCustomAggregateFormula,
    getRowId: resolveRowId
  })
})

const processedPivotRows = computed(() => {
  if (!isPivotMode.value) {
    return []
  }
  return resolveClientSortedRows({
    rows: pivotResult.value.rows,
    columns: visibleColumns.value,
    sortModel: sortModel.value
  })
})

const processedRows = computed(() => {
  return resolveGridProcessedRows(
    props.rowModelType,
    isPivotMode.value,
    processedPivotRows.value,
    processedClientRows.value
  )
})

const conditionalFormatRows = computed(() => {
  return getGridConditionalFormatRows({
    rowModelType: props.rowModelType,
    serverRows: getLoadedServerRows(),
    processedRows: processedRows.value,
    isExcludedRow: row => isSyntheticRowData(row) || isLoadingRowData(row)
  })
})

const conditionalFormatColumnStats = computed<Record<string, ConditionalFormatColumnStatsEntry>>(() => {
  return buildGridConditionalFormatColumnStats(conditionalFormatRows.value, visibleColumns.value, {
    isSpecialColumn
  })
})

const totalPages = computed(() => {
  return getGridTotalPages(
    props.rowModelType,
    pagination.value.enabled,
    processedRows.value.length,
    pagination.value.pageSize
  )
})

const paginationTotalRows = computed(() => {
  return getGridPaginationTotalRows(
    props.rowModelType,
    serverRowCount.value,
    processedRows.value.length
  )
})

const paginationPageItems = computed(() => {
  return buildGridPaginationPageItems(currentPage.value, totalPages.value)
})

const pagedRows = computed(() => {
  return getGridPagedRows(
    props.rowModelType,
    processedRows.value,
    pagination.value.enabled,
    currentPage.value,
    pagination.value.pageSize
  )
})

const virtualRowCount = computed(() => {
  return getGridVirtualRowCount(
    props.rowModelType,
    serverRowCount.value,
    pagedRows.value.length
  )
})

const virtualEnabled = computed(() => {
  return isGridVirtualizationEnabled({
    rowModelType: props.rowModelType,
    masterDetail: props.masterDetail,
    paginationEnabled: pagination.value.enabled,
    rowCount: virtualRowCount.value
  })
})

const parsePixelHeight = (value: string | number | undefined): number | null => {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (/^\d+(?:\.\d+)?(?:px)?$/i.test(trimmed)) {
      const parsed = Number.parseFloat(trimmed)
      return Number.isFinite(parsed) && parsed > 0 ? parsed : null
    }
  }
  return null
}

const virtualViewportHeight = computed(() => {
  const clientHeight = bodyClientHeightRef.value > 0
    ? bodyClientHeightRef.value
    : bodyRef.value?.clientHeight
  const viewport =
    typeof clientHeight === 'number' && clientHeight > 0
      ? clientHeight
      : (parsePixelHeight(props.height) ?? 480)
  return Math.max(120, viewport)
})

const virtualVisibleCount = computed(() => {
  return getGridVirtualVisibleCount(virtualViewportHeight.value, virtualRowHeight.value, VIRTUAL_BUFFER_ROWS)
})

const logicalVirtualContentHeight = computed(() => {
  return getGridVirtualContentHeight(virtualEnabled.value, virtualRowCount.value, virtualRowHeight.value)
})

const effectiveVirtualContentHeight = computed(() => {
  return getGridEffectiveVirtualContentHeight(
    virtualEnabled.value,
    logicalVirtualContentHeight.value,
    EFFECTIVE_MAX_VIRTUAL_CONTENT_HEIGHT_PX
  )
})

const logicalVirtualScrollableHeight = computed(() => {
  return getGridVirtualScrollableHeight(
    virtualEnabled.value,
    logicalVirtualContentHeight.value,
    virtualViewportHeight.value
  )
})

const effectiveVirtualScrollableHeight = computed(() => {
  return getGridVirtualScrollableHeight(
    virtualEnabled.value,
    effectiveVirtualContentHeight.value,
    virtualViewportHeight.value
  )
})

const resolveDomScrollableHeight = () => {
  if (domScrollableHeightRef.value > 0) {
    return domScrollableHeightRef.value
  }
  return effectiveVirtualScrollableHeight.value
}

const logicalVirtualScrollTop = computed(() => {
  return getGridLogicalVirtualScrollTop({
    enabled: virtualEnabled.value,
    virtualScrollTop: virtualScrollTop.value,
    logicalScrollableHeight: logicalVirtualScrollableHeight.value,
    effectiveScrollableHeight: resolveDomScrollableHeight(),
    rowHeight: virtualRowHeight.value,
    topSnapRows: DOM_TOP_SNAP_ROWS,
    bottomSnapRows: DOM_BOTTOM_SNAP_ROWS
  })
})

const isVirtualScrollNearBottom = computed(() => {
  return isGridVirtualScrollNearBottom({
    enabled: virtualEnabled.value,
    virtualScrollTop: virtualScrollTop.value,
    logicalVirtualScrollTop: logicalVirtualScrollTop.value,
    logicalScrollableHeight: logicalVirtualScrollableHeight.value,
    rowHeight: virtualRowHeight.value,
    snapRows: DOM_BOTTOM_SNAP_ROWS,
    logicalEdgeRows: 8,
    domScrollableHeight: domScrollableHeightRef.value > 0 ? domScrollableHeightRef.value : null
  })
})

const isVirtualScrollNearTop = computed(() => {
  const body = bodyRef.value
  return isGridVirtualScrollNearTop({
    enabled: virtualEnabled.value,
    virtualScrollTop: virtualScrollTop.value,
    logicalVirtualScrollTop: logicalVirtualScrollTop.value,
    logicalScrollableHeight: logicalVirtualScrollableHeight.value,
    rowHeight: virtualRowHeight.value,
    snapRows: DOM_TOP_SNAP_ROWS,
    logicalEdgeRows: 8,
    hasDomElement: !!body
  })
})

const virtualStartIndex = computed(() => {
  return getGridVirtualStartIndex({
    enabled: virtualEnabled.value,
    server: props.rowModelType === 'server',
    nearTop: isVirtualScrollNearTop.value,
    nearBottom: isVirtualScrollNearBottom.value,
    maxRows: virtualRowCount.value,
    visibleCount: virtualVisibleCount.value,
    logicalVirtualScrollTop: logicalVirtualScrollTop.value,
    rowHeight: virtualRowHeight.value,
    bufferRows: VIRTUAL_BUFFER_ROWS
  })
})

const virtualEndIndex = computed(() => {
  return getGridVirtualEndIndex({
    enabled: virtualEnabled.value,
    server: props.rowModelType === 'server',
    nearTop: isVirtualScrollNearTop.value,
    nearBottom: isVirtualScrollNearBottom.value,
    maxRows: virtualRowCount.value,
    visibleCount: virtualVisibleCount.value,
    logicalVirtualScrollTop: logicalVirtualScrollTop.value,
    rowHeight: virtualRowHeight.value,
    bufferRows: VIRTUAL_BUFFER_ROWS,
    virtualStartIndex: virtualStartIndex.value
  })
})

const viewportRowStartIndex = computed(() => {
  return getGridViewportRowStartIndex(
    virtualEnabled.value,
    logicalVirtualScrollTop.value,
    virtualRowHeight.value
  )
})

const viewportRowEndIndex = computed(() => {
  return getGridViewportRowEndIndex({
    enabled: virtualEnabled.value,
    maxRows: virtualRowCount.value,
    rowHeight: virtualRowHeight.value,
    viewportHeight: virtualViewportHeight.value,
    viewportRowStartIndex: viewportRowStartIndex.value
  })
})

const virtualPaddingTop = computed(() => {
  return getGridVirtualPaddingTop({
    enabled: virtualEnabled.value,
    server: props.rowModelType === 'server',
    nearTop: isVirtualScrollNearTop.value,
    nearBottom: isVirtualScrollNearBottom.value,
    virtualStartIndex: virtualStartIndex.value,
    virtualEndIndex: virtualEndIndex.value,
    logicalScrollableHeight: logicalVirtualScrollableHeight.value,
    effectiveScrollableHeight: effectiveVirtualScrollableHeight.value,
    effectiveContentHeight: effectiveVirtualContentHeight.value,
    rowHeight: virtualRowHeight.value
  })
})

const virtualPaddingBottom = computed(() => {
  return getGridVirtualPaddingBottom({
    enabled: virtualEnabled.value,
    server: props.rowModelType === 'server',
    nearBottom: isVirtualScrollNearBottom.value,
    virtualStartIndex: virtualStartIndex.value,
    virtualEndIndex: virtualEndIndex.value,
    virtualPaddingTop: virtualPaddingTop.value,
    effectiveContentHeight: effectiveVirtualContentHeight.value,
    rowHeight: virtualRowHeight.value
  })
})

const virtualPaddingTopChunks = computed(() => {
  return splitGridVirtualSpacerHeight(virtualPaddingTop.value, MAX_SINGLE_SPACER_HEIGHT_PX)
})

const virtualPaddingBottomChunks = computed(() => {
  return splitGridVirtualSpacerHeight(virtualPaddingBottom.value, MAX_SINGLE_SPACER_HEIGHT_PX)
})

const pagedDataRowPrefixCounts = computed<Int32Array | null>(() => {
  if (props.rowModelType === 'server') {
    return null
  }
  return buildGridDataRowPrefixCounts(pagedRows.value)
})

const renderRows = computed<RenderRowItem[]>(() => {
  const start = virtualEnabled.value ? virtualStartIndex.value : 0
  const end = virtualEnabled.value
    ? virtualEndIndex.value
    : virtualRowCount.value

  return buildGridRenderRows({
    rowModelType: props.rowModelType,
    start,
    end,
    pagedRows: pagedRows.value,
    dataRowPrefixCounts: pagedDataRowPrefixCounts.value,
    getServerRowAt: (index: number) => getServerRowAt(index, false),
    resolveRowId
  })
})

watch(
  renderRows,
  (rows) => {
    if (props.rowModelType === 'server') {
      const missingBlocks = new Set<number>()
      for (let i = 0; i < rows.length; i += 1) {
        const item = rows[i]
        if (isLoadingRowData(item.row)) {
          missingBlocks.add(Math.floor(item.sourceIndex / serverBlockSize.value))
        }
      }
      missingBlocks.forEach((blockIndex) => {
        void loadServerBlock(blockIndex)
      })
    }

    if (!props.masterDetail) {
      return
    }

    const next = collectVisibleMasterDetailParentRowIds(rows)
    if (!areGridRowIdSetsEqual(renderedDetailRowIds.value, next)) {
      renderedDetailRowIds.value = next
    }
  },
  { flush: 'post', immediate: true }
)

watch(
  canUseClientRowDragSort,
  (enabled) => {
    if (!enabled) {
      clearPointerRowDragState()
      clearRowDragState()
    }
  }
)

watch(
  resolvedSideBarConfig,
  (config) => {
    const nextState = reconcileGridSideBarRuntimeState(config, {
      visible: sideBarVisible.value,
      activePanel: activeSidePanel.value
    })
    sideBarVisible.value = nextState.visible
    activeSidePanel.value = nextState.activePanel
  },
  { immediate: true }
)

const statusTotalRows = computed(() => {
  return getGridStatusTotalRows(props.rowModelType, localRows.value.length, serverRowCount.value)
})
const statusDisplayedRows = computed(() => {
  return getGridStatusDisplayedRows(
    props.rowModelType,
    processedRows.value,
    serverRowCount.value,
    isSelectableLeafRow
  )
})
const statusLoadedRows = computed(() => {
  return getGridStatusLoadedRows(
    props.rowModelType,
    processedRows.value,
    serverBlockCache.value.values(),
    isSelectableLeafRow
  )
})
const statusPageRows = computed(() => {
  return getGridStatusPageRows(
    props.rowModelType,
    pagedRows.value,
    serverRowCount.value,
    isSelectableLeafRow
  )
})
const statusSelectedRows = computed(() => getSelectedRowCount())
const selectableHeaderRows = computed(() => {
  return buildGridHeaderSelectableRowItems({
    rowModelType: props.rowModelType,
    selectableVisibleRows: props.rowModelType === 'server' ? selectableVisibleRows.value : [],
    processedRows: processedRows.value,
    getRowId: resolveRowId,
    isSelectableRow: isSelectableLeafRow
  })
})
const selectableVisibleRows = computed(() => {
  return renderRows.value.filter(item => isSelectableLeafRow(item.row))
})
const clientSelectedRows = computed(() => selectedRowIdSet.value.size
  ? getGridSelectedRows(selectableHeaderRows.value, selectedRowIdSet.value)
  : []
)
const selectionHeaderState = computed(() => {
  return getGridHeaderSelectionState({
    hasSelectionColumn: !!selectionColumn.value,
    rowModelType: props.rowModelType,
    displayedRowCount: statusDisplayedRows.value,
    selectableRowCount: selectableHeaderRows.value.length,
    selectedRowCount: statusSelectedRows.value
  })
})
const selectionHeaderChecked = computed(() => selectionHeaderState.value.checked)
const selectionHeaderIndeterminate = computed(() => selectionHeaderState.value.indeterminate)
const statusSummaryScanRows = computed(() => {
  return getGridStatusSummaryScanRows(statusDisplayedRows.value, STATUS_SUMMARY_MAX_SCAN_ROWS)
})
const statusSummaryApproximate = computed(() => {
  return isGridStatusSummaryApproximate(statusDisplayedRows.value, STATUS_SUMMARY_MAX_SCAN_ROWS)
})
const selectedRangeMatrices = computed(() => getSelectedRangeMatrices())
const selectedRangeStatus = computed(() => {
  return getGridSelectedRangeStatus(selectedRangeMatrices.value)
})
const statusNumericSummaries = computed(() => {
  return buildGridStatusNumericSummaries({
    rowModelType: props.rowModelType,
    selectedMatrices: selectedRangeMatrices.value as GridStatusRangeMatrix[],
    visibleColumns: visibleColumns.value,
    processedRows: processedRows.value,
    displayedRowCount: statusDisplayedRows.value,
    maxScanRows: STATUS_SUMMARY_MAX_SCAN_ROWS,
    isExcludedRow: isSyntheticRowData
  })
})

watch(
  () => props.columns,
  (nextColumns) => {
    const prepared = prepareGridColumnsForState(nextColumns)
    localColumns.value = props.columnLayout
      ? applyGridColumnLayout(prepared, props.columnLayout)
      : reorderColumnsByFields(prepared, localColumns.value.map(column => column.field))
    initialColumns.value = prepareGridColumnsForState(nextColumns)
  },
  { immediate: true, deep: true }
)

watch(() => props.columnLayout, layout => {
  if (layout) localColumns.value = applyGridColumnLayout(localColumns.value, layout)
})

watch(
  () => props.rows,
  (nextRows) => {
    if (props.rowModelType === 'server') {
      localRows.value = []
      return
    }

    if (lastEmittedRowsSnapshot !== null && nextRows === lastEmittedRowsSnapshot) {
      lastEmittedRowsSnapshot = null
      return
    }
    lastEmittedRowsSnapshot = null

    localRows.value = evaluateRows(cloneGridRows(nextRows))
    sortedRowsState.value = null
    sortWorkerState.value = {
      ...sortWorkerState.value,
      running: false
    }
    initializeTreeExpansion(localRows.value)
    expandedDetailRowIds.value = new Set()
    renderedDetailRowIds.value = new Set()
    currentPage.value = 1
  },
  { immediate: true }
)

watch(
  () => [props.rowModelType, props.serverDatasource, props.serverRowCount],
  () => {
    if (props.rowModelType !== 'server') {
      return
    }

    refreshServerData()
  },
  { immediate: true }
)

watch(
  () => props.serverDatasource,
  () => {
    serverEditedCellMap.value = new Map()
  }
)

watch(
  () => props.rowModelType,
  (next, prev) => {
    if (prev === 'server' && next !== 'server') {
      serverEditedCellMap.value = new Map()
    }
    if (next === 'server') {
      rollbackBatchEdit()
      undoStack.value = []
      redoStack.value = []
    }
  }
)

watch(
  () => [filterModel.value, quickFilterAppliedText.value],
  () => {
    headerMenuServerFullSetFilterOptions.value = {}
  },
  { deep: true }
)

watch(
  () => props.rowGroupFields,
  (fields) => {
    syncRowGroupFieldsFromProps(fields)
  },
  { immediate: true, deep: true }
)

watch(
  () => props.pivotFields,
  (fields) => {
    syncPivotFieldsFromProps(fields)
  },
  { immediate: true, deep: true }
)

watch(
  () => [props.treeData, props.treeExpandDefault, props.treeChildrenField],
  () => {
    initializeTreeExpansion(localRows.value)
  },
  {}
)

watch(
  () => props.masterDetail,
  (enabled) => {
    if (!enabled) {
      expandedDetailRowIds.value = new Set()
      renderedDetailRowIds.value = new Set()
      return
    }
    applyInternalClientStructureState({
      rowGroupFields: rowGroupFields.value,
      pivotFields: pivotFields.value
    })
  },
  { immediate: true }
)

watch(
  () => props.quickFilterText,
  (text) => {
    quickFilterText.value = String(text || '')
    sortedRowsState.value = null
  },
  { immediate: true }
)

watch(
  () => props.advancedFilterModel,
  (model) => {
    setAdvancedFilterModelInternal(model || null)
  },
  { deep: true }
)

watch(
  () => props.batchEdit,
  (enabled) => {
    if (enabled) {
      startBatchEdit()
      return
    }
    if (batchEditActive.value) {
      rollbackBatchEdit()
    }
  }
)

watch(
  canUseClientGrouping,
  (enabled) => {
    if (!enabled) {
      applyInternalClientStructureState({
        rowGroupFields: rowGroupFields.value,
        pivotFields: pivotFields.value
      })
      return
    }
    syncRowGroupFieldsFromProps(props.rowGroupFields, { force: true })
  },
  { immediate: true }
)

watch(
  canUseClientPivot,
  () => {
    syncPivotFieldsFromProps(props.pivotFields, { force: true })
  },
  { immediate: true }
)

watch(
  quickFilterText,
  (text) => {
    if (quickFilterDebounceTimer) {
      clearTimeout(quickFilterDebounceTimer)
    }
    quickFilterDebounceTimer = setTimeout(() => {
      quickFilterAppliedText.value = text
      sortedRowsState.value = null
      currentPage.value = 1
      if (props.rowModelType === 'server') {
        refreshServerData()
      }
      quickFilterDebounceTimer = null
    }, QUICK_FILTER_DEBOUNCE_MS)
  }
)

watch(
  [
    () => quickFilteredClientRows.value,
    () => sortModel.value,
    () => pipelineColumns.value,
    () => props.rowModelType
  ],
  ([rows, sorts, columns, rowModelType]) => {
    if (rowModelType === 'server' || sorts.length === 0) {
      sortedRowsState.value = null
      sortWorkerState.value = {
        ...sortWorkerState.value,
        running: false
      }
      return
    }

    if (!shouldUseSortWorker.value || sortWorkerState.value.fallback) {
      sortWorkerState.value = {
        ...sortWorkerState.value,
        running: false
      }
      return
    }

    startWorkerSortIfNeeded(rows, sorts, columns)
  },
  {}
)

watch(
  () => props.pagination?.pageSize,
  (nextPageSize) => {
    if (!nextPageSize) {
      return
    }
    setPageSize(nextPageSize)
  },
  { immediate: true }
)

watch(
  [processedRows, () => pagination.value.enabled, () => pagination.value.pageSize, () => serverRowCount.value],
  () => {
    currentPage.value = clampGridCurrentPage(currentPage.value, totalPages.value)

    if (props.rowModelType !== 'server') {
      const nextSelectedRowIds = pruneGridClientSelectedRowIdSet({
        rowModelType: props.rowModelType,
        rows: processedRows.value,
        selectedRowIdSet: selectedRowIdSet.value,
        getRowId: resolveRowId,
        isSelectableRow: isSelectableLeafRow
      })
      if (!areGridRowIdSetsEqual(selectedRowIdSet.value, nextSelectedRowIds)) {
        selectedRowIdSet.value = nextSelectedRowIds
        emitSelectionChange()
      }
    }

    if (cellRangeSelection.value || cellRangeSelections.value.length > 0) {
      const visibleFieldNames = visibleDataColumns.value.map((column: ColumnDef) => column.field)
      const clampedSelections = cellRangeSelections.value
        .map(range => clampGridCellRangeToRowCount(range, virtualRowCount.value, visibleFieldNames))
        .filter((range): range is CellRange => !!range)
      const clampedPrimary = cellRangeSelection.value
        ? clampGridCellRangeToRowCount(cellRangeSelection.value, virtualRowCount.value, visibleFieldNames)
        : (clampedSelections[clampedSelections.length - 1] || null)

      if (clampedPrimary) {
        cellRangeSelection.value = clampedPrimary
        cellRangeSelections.value = clampedSelections.length > 0 ? clampedSelections : [clampedPrimary]
      } else {
        clearCellRangeSelection()
      }
    }

    scheduleClampBodyScrollPosition()
  },
  {}
)

watch(
  estimatedTotalTableWidth,
  () => {
    scheduleClampBodyScrollPosition()
    scheduleMeasureVerticalScrollbarWidth()
  },
  {}
)

watch(
  configuredRowHeightPx,
  () => {
    scheduleClampBodyScrollPosition()
    scheduleMeasureVerticalScrollbarWidth()
  },
  { immediate: true }
)

watch(
  [() => pagination.value.enabled, () => currentPage.value, () => pagination.value.pageSize],
  () => {
    if (props.rowModelType === 'server') {
      return
    }
    virtualScrollTop.value = 0
    virtualScrollLeft.value = 0
    lastBodyScrollTop = 0
    lastBodyScrollLeft = 0
    if (headerViewportRef.value) {
      headerViewportRef.value.scrollLeft = 0
    }
    if (bodyRef.value) {
      bodyRef.value.scrollTop = 0
      bodyRef.value.scrollLeft = 0
    }
  },
  {}
)

watch(
  pagedRows,
  () => {
    if (props.rowModelType === 'server') {
      return
    }
    scheduleClampBodyScrollPosition()
  },
  {}
)

onMounted(() => {
  bindBodyScrollbarObserver()
  scheduleMeasureVerticalScrollbarWidth()
  document.addEventListener('click', closeHeaderMenu)
  document.addEventListener('click', closeHeaderActionMenu)
  document.addEventListener('click', closeContextMenu)
  document.addEventListener('pointerdown', handleTransientMenuOutsideInteraction, true)
  document.addEventListener('contextmenu', handleTransientMenuOutsideInteraction, true)
  document.addEventListener('focusin', handleTransientMenuOutsideInteraction, true)
  document.addEventListener('visibilitychange', handleDocumentVisibilityChange)
  document.addEventListener('keydown', handleGlobalKeydown)
  document.addEventListener('mousemove', handleColumnResizeMove)
  document.addEventListener('mousemove', extendCellRangeSelectionFromPointer)
  document.addEventListener('mouseup', stopColumnResize)
  document.addEventListener('mouseup', finalizeCellRangeSelection)
  document.addEventListener('mouseup', finalizeRowNumberSelection)
  document.addEventListener('mousedown', handleDocumentMouseDownForRange)
  window.addEventListener('blur', handleWindowBlur)
  window.addEventListener('resize', scheduleMeasureVerticalScrollbarWidth)
})

onUnmounted(() => {
  if (scrollbarMeasureFrameId !== null) {
    cancelAnimationFrame(scrollbarMeasureFrameId)
    scrollbarMeasureFrameId = null
  }
  if (bodyResizeObserver) {
    bodyResizeObserver.disconnect()
    bodyResizeObserver = null
  }
  if (headerScrollFrameId !== null) {
    cancelAnimationFrame(headerScrollFrameId)
    headerScrollFrameId = null
  }
  if (clampScrollFrameId !== null) {
    cancelAnimationFrame(clampScrollFrameId)
    clampScrollFrameId = null
  }
  if (bodyScrollFrameId !== null) {
    cancelAnimationFrame(bodyScrollFrameId)
    bodyScrollFrameId = null
  }
  pendingBodyScrollTarget = null
  if (resizeFrameId !== null) {
    cancelAnimationFrame(resizeFrameId)
    resizeFrameId = null
  }
  terminateSortWorker()
  if (quickFilterDebounceTimer) {
    clearTimeout(quickFilterDebounceTimer)
    quickFilterDebounceTimer = null
  }
  clearCellRendererScrollIdleState()
  cellRendererScrollActive.value = false
  columnFilterDebounceTimers.forEach((timer) => clearTimeout(timer))
  columnFilterDebounceTimers.clear()
  sideBarConditionDebounceTimers.forEach((timer) => clearTimeout(timer))
  sideBarConditionDebounceTimers.clear()
  headerRowConditionFilterStateMap.value = {}
  document.removeEventListener('click', closeHeaderMenu)
  document.removeEventListener('click', closeHeaderActionMenu)
  document.removeEventListener('click', closeContextMenu)
  document.removeEventListener('pointerdown', handleTransientMenuOutsideInteraction, true)
  document.removeEventListener('contextmenu', handleTransientMenuOutsideInteraction, true)
  document.removeEventListener('focusin', handleTransientMenuOutsideInteraction, true)
  document.removeEventListener('visibilitychange', handleDocumentVisibilityChange)
  document.removeEventListener('keydown', handleGlobalKeydown)
  document.removeEventListener('mousemove', handleColumnResizeMove)
  document.removeEventListener('mousemove', extendCellRangeSelectionFromPointer)
  removeFillHandleListeners()
  document.removeEventListener('mousemove', handlePointerRowDragMove)
  document.removeEventListener('mouseup', stopColumnResize)
  document.removeEventListener('mouseup', handlePointerRowDragEnd)
  document.removeEventListener('mouseup', finalizeCellRangeSelection)
  document.removeEventListener('mouseup', finalizeRowNumberSelection)
  document.removeEventListener('mousedown', handleDocumentMouseDownForRange)
  window.removeEventListener('blur', handleWindowBlur)
  window.removeEventListener('resize', scheduleMeasureVerticalScrollbarWidth)
})

watch(
  [processedRows, visibleColumns, serverBlockCache],
  () => {
    if (!findText.value.trim()) {
      return
    }

    const currentKey = activeFindMatchKey.value
    rebuildFindMatches(findText.value)

    if (findMatches.value.length === 0) {
      activeFindIndex.value = -1
      return
    }

    if (currentKey) {
      const nextIndex = findMatches.value.findIndex(item => getGridFindMatchKey(item.rowId, item.field) === currentKey)
      if (nextIndex >= 0) {
        activeFindIndex.value = nextIndex
        return
      }
    }

    activeFindIndex.value = 0
  },
  {}
)

function resolveRowId(row: any, fallbackIndex: number): string | number {
  if (isGroupRowData(row)) {
    return `group_${String(row.__groupKey)}_${row.__groupFooter ? 'footer' : 'header'}`
  }
  if (isDetailRowData(row)) {
    return `detail_${String(row.__detailParentId)}_${fallbackIndex}`
  }

  const getRowId = props.getRowId
  if (getRowId) {
    const id = getRowId(row)
    if (id !== null && id !== undefined) {
      return id
    }
  }
  if (row && (typeof row.id === 'string' || typeof row.id === 'number')) {
    return row.id
  }

  const internalRowId = ensureInternalRowId(row)
  if (internalRowId) {
    return internalRowId
  }

  return fallbackIndex
}

const getHeaderGroupCellStyle = (cell: HeaderGroupCell) => {
  return buildGridHeaderGroupCellStyle({
    width: cell.width,
    pinned: cell.pinned,
    firstField: cell.firstField,
    lastField: cell.lastField,
    isSpacer: cell.isSpacer,
    pinnedLeftOffsetMap: pinnedLeftOffsetMap.value,
    pinnedRightOffsetMap: pinnedRightOffsetMap.value
  })
}

const getRenderColumnStyle = (
  item: VirtualRenderColumnItem,
  section: 'headerMain' | 'headerFilter' | 'cell' | 'footer' = 'cell'
) => {
  if (item.column) {
    const cached = staticColumnLayout.value.styleMaps[section].get(item.key)
    if (cached) {
      return cached
    }
  }
  return buildGridRenderColumnStyle({
    item,
    section,
    getColumnWidth: getRenderColumnWidth,
    pinnedLeftOffsetMap: pinnedLeftOffsetMap.value,
    pinnedRightOffsetMap: pinnedRightOffsetMap.value
  })
}

const getSortIndicator = (field: string) => {
  const item = sortModel.value.find(sort => sort.field === field)
  return getGridSortIndicator(item?.sort)
}

const getTextFilterValue = (field: string) => {
  const item = filterModel.value.find(filter => filter.field === field && filter.type === 'text')
  return getGridTextFilterInputValue(item?.value)
}

const resolveTextFilterConditionState = (field: string): {
  relation: HeaderMenuTextConditionRelation
  conditions: HeaderMenuTextConditionItem[]
} => {
  const item = filterModel.value.find(filter => filter.field === field && filter.type === 'text')
  return resolveGridHeaderMenuTextConditionState(item?.value)
}

const setHeaderMenuTextConditionInput = (value: string) => {
  headerMenuTextConditionInput.value = normalizeGridHeaderMenuTextConditionInput(value)
}

const setHeaderMenuTextConditionMode = (mode: string) => {
  headerMenuTextConditionMode.value = normalizeGridHeaderMenuTextConditionModeInput(mode)
}

const hasColumnActiveFilter = (field: string) => {
  return filterModel.value.some(item => item.field === field)
}

const handleColumnTextFilter = (field: string, value: string) => {
  filterModel.value = updateTextFilterModel(filterModel.value, field, value)
  sortedRowsState.value = null
  currentPage.value = 1
  if (props.rowModelType === 'server') {
    refreshServerData()
  }
  emit('filterChange', cloneFilterModelItems(filterModel.value))
}

const handleColumnTextFilterConditions = (
  field: string,
  relation: HeaderMenuTextConditionRelation,
  conditions: HeaderMenuTextConditionItem[]
) => {
  filterModel.value = updateTextConditionFilterModel(filterModel.value, field, relation, conditions)
  sortedRowsState.value = null
  currentPage.value = 1
  if (props.rowModelType === 'server') {
    refreshServerData()
  }
  emit('filterChange', cloneFilterModelItems(filterModel.value))
}

const getHeaderMenuTextConditionPlaceholder = (column: ColumnDef | null) => {
  const placeholder = column ? getColumnFilterPlaceholder(column) : '筛选'
  return getGridHeaderMenuTextConditionPlaceholder(placeholder)
}

const handleColumnNumberFilter = (
  field: string,
  value: string,
  operator: HeaderMenuConditionOperator = 'eq',
  secondaryValue = '',
  preserveConditionDraft = false
) => {
  if (!preserveConditionDraft) {
    clearSideBarConditionState(field)
    clearHeaderRowConditionState(field)
  }
  filterModel.value = updateNumberFilterModel(filterModel.value, field, value, operator, secondaryValue)
  sortedRowsState.value = null
  currentPage.value = 1
  if (props.rowModelType === 'server') {
    refreshServerData()
  }
  emit('filterChange', cloneFilterModelItems(filterModel.value))
}

const handleColumnDateFilter = (
  field: string,
  value: string,
  operator: HeaderMenuConditionOperator = 'eq',
  secondaryValue = '',
  preserveConditionDraft = false
) => {
  if (!preserveConditionDraft) {
    clearSideBarConditionState(field)
    clearHeaderRowConditionState(field)
  }
  filterModel.value = updateDateFilterModel(filterModel.value, field, value, operator, secondaryValue)
  sortedRowsState.value = null
  currentPage.value = 1
  if (props.rowModelType === 'server') {
    refreshServerData()
  }
  emit('filterChange', cloneFilterModelItems(filterModel.value))
}

const applyColumnSetFilter = (field: string, values: string[]) => {
  filterModel.value = updateSetFilterModel(filterModel.value, field, values)
  sortedRowsState.value = null
  currentPage.value = 1
  if (props.rowModelType === 'server') {
    refreshServerData()
  }
  emit('filterChange', cloneFilterModelItems(filterModel.value))
}

const resolveColumnFilterInputState = (column: ColumnDef | null | undefined) => {
  return resolveGridColumnFilterInputState({
    column,
    columns: localColumns.value,
    resolveSourceField: resolveMenuSourceField,
    pendingInputMap: columnFilterInputMap.value,
    filterModel: filterModel.value
  })
}

const getColumnFilterInputType = (column: ColumnDef) => {
  return resolveColumnFilterInputState(column).type
}

const getColumnFilterPlaceholder = (column: ColumnDef) => {
  return resolveColumnFilterInputState(column).placeholder
}

const getColumnFilterInputValue = (column: ColumnDef) => {
  return resolveColumnFilterInputState(column).value
}

const setPendingColumnFilterInput = (field: string, value: string) => {
  columnFilterInputMap.value = updateGridColumnFilterPendingInputMap(columnFilterInputMap.value, field, value)
}

const clearPendingColumnFilterInput = (field: string) => {
  columnFilterInputMap.value = clearGridColumnFilterPendingInputMap(columnFilterInputMap.value, field)
}

const handleColumnFilterInput = (column: ColumnDef, value: string) => {
  const sourceField = resolveFilterSourceField(column)
  if (!sourceField) {
    return
  }

  setPendingColumnFilterInput(sourceField, value)

  const previous = columnFilterDebounceTimers.get(sourceField)
  if (previous) {
    clearTimeout(previous)
  }

  const timer = setTimeout(() => {
    const nextValue = columnFilterInputMap.value[sourceField] ?? ''
    const sourceColumn = resolveSourceColumnForFilter(column) || column
    if (sourceColumn.type === 'number') {
      handleColumnNumberFilter(sourceField, nextValue)
    } else if (sourceColumn.type === 'date') {
      handleColumnDateFilter(sourceField, nextValue)
    } else {
      handleColumnTextFilter(sourceField, nextValue)
    }

    clearPendingColumnFilterInput(sourceField)
    columnFilterDebounceTimers.delete(sourceField)
  }, COLUMN_FILTER_DEBOUNCE_MS)

  columnFilterDebounceTimers.set(sourceField, timer)
}

const toggleSideBar = (panel: GridToolPanelKey) => {
  const nextState = resolveGridSideBarToggleState({
    config: resolvedSideBarConfig.value,
    panel,
    visible: sideBarVisible.value,
    activePanel: activeSidePanel.value
  })
  sideBarVisible.value = nextState.visible
  activeSidePanel.value = nextState.activePanel
}

const setColumnPinned = (field: string, pinned: string) => {
  localColumns.value = updateGridColumnPinned(localColumns.value, field, pinned)
  emitColumnLayout()
}

const setColumnHidden = (field: string, hidden: boolean) => {
  localColumns.value = updateGridColumnHidden(localColumns.value, field, hidden)
  emitColumnLayout()
}

const setColumnConditionalFormat = (
  field: string,
  preset: GridConditionalFormatPreset
) => {
  localColumns.value = updateGridColumnConditionalFormat(localColumns.value, field, preset, isSpecialColumn)
}

const showAllColumns = () => {
  localColumns.value = showAllGridColumns(localColumns.value)
  emitColumnLayout()
}

const resetColumnState = () => {
  localColumns.value = prepareGridColumnsForState(initialColumns.value)
  emitColumnLayout()
  syncRowGroupFieldsFromProps(props.rowGroupFields, { force: true })
  syncPivotFieldsFromProps(props.pivotFields, { force: true })
}

const handlePanelColumnDragStart = (field: string, event: DragEvent) => {
  draggingPanelColumnField.value = field
  event.dataTransfer?.setData('text/plain', field)
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
  }
}

const handlePanelColumnDrop = (field: string, event: DragEvent) => {
  const source = draggingPanelColumnField.value || event.dataTransfer?.getData('text/plain') || ''
  draggingPanelColumnField.value = ''
  if (!source || source === field) {
    return
  }
  localColumns.value = moveColumnByField(localColumns.value, source, field)
  emitColumnLayout()
}

const clearAllFilters = () => {
  columnFilterDebounceTimers.forEach((timer) => clearTimeout(timer))
  columnFilterDebounceTimers.clear()
  sideBarConditionDebounceTimers.forEach((timer) => clearTimeout(timer))
  sideBarConditionDebounceTimers.clear()
  const clearedState = createClearedGridFilterRuntimeState()
  columnFilterInputMap.value = clearedState.columnFilterInputMap
  sideBarConditionFilterStateMap.value = clearedState.sideBarConditionFilterStateMap
  headerRowConditionFilterStateMap.value = {}
  filterModel.value = clearedState.filterModel
  advancedFilterModel.value = clearedState.advancedFilterModel
  resetAdvancedFilterDraft()
  emit('filterChange', [])
}

const rebuildFindMatches = (text: string) => {
  const rows = props.rowModelType === 'server'
    ? getLoadedServerRowEntries()
    : buildGridClientFindRowEntries({
        rows: pagedRows.value,
        getRowId: resolveRowId,
        isExcludedRow: row => isSyntheticRowData(row) || isLoadingRowData(row)
      })

  findMatches.value = buildGridFindMatches(text, rows, visibleColumns.value)
}

const handleFindTextInput = () => {
  rebuildFindMatches(findText.value)
  activeFindIndex.value = findMatches.value.length > 0 ? 0 : -1
}

const scrollCellIntoView = (rowId: string | number, field: string, sourceIndex?: number | null) => {
  const body = bodyRef.value
  if (!body) {
    return false
  }

  const renderRow = typeof sourceIndex === 'number'
    ? renderRows.value.find(item => item.sourceIndex === sourceIndex) || renderRows.value.find(item => item.rowId === rowId)
    : renderRows.value.find(item => item.rowId === rowId)
  const column = renderColumns.value.find(item => item.field === field)
    || visibleColumns.value.find(item => item.field === field)
  const targetRowIndex = typeof sourceIndex === 'number' ? sourceIndex : renderRow?.sourceIndex
  if (targetRowIndex === undefined || targetRowIndex === null || !column) {
    return false
  }

  if (virtualEnabled.value) {
    const rowTop = targetRowIndex * virtualRowHeight.value
    const rowBottom = rowTop + virtualRowHeight.value
    const viewportTop = logicalVirtualScrollTop.value
    const viewportBottom = viewportTop + body.clientHeight

    if (rowTop < viewportTop) {
      body.scrollTop = getGridEffectiveScrollTopForLogicalTop({
        enabled: virtualEnabled.value,
        logicalScrollTop: rowTop,
        logicalScrollableHeight: logicalVirtualScrollableHeight.value,
        effectiveScrollableHeight: effectiveVirtualScrollableHeight.value
      })
      handleBodyScroll(new Event('scroll'))
    } else if (rowBottom > viewportBottom) {
      body.scrollTop = getGridEffectiveScrollTopForLogicalTop({
        enabled: virtualEnabled.value,
        logicalScrollTop: Math.max(0, rowBottom - body.clientHeight),
        logicalScrollableHeight: logicalVirtualScrollableHeight.value,
        effectiveScrollableHeight: effectiveVirtualScrollableHeight.value
      })
      handleBodyScroll(new Event('scroll'))
    }
  }

  const targetColumnIndex = getVisibleColumnIndexByField(field)
  if (targetColumnIndex >= 0) {
    const pinnedLeftWidth = leftPinnedTotalWidth.value
    const centerColumnIndex = centerColumns.value.findIndex(item => item.field === field)
    const targetColumnOffset = column.pinned === 'left'
      ? (pinnedLeftOffsetMap.value.get(field) || 0)
      : column.pinned === 'right'
        ? Math.max(0, estimatedTotalTableWidth.value - rightPinnedTotalWidth.value + (pinnedRightOffsetMap.value.get(field) || 0))
        : pinnedLeftWidth + (centerPrefixWidths.value[Math.max(0, centerColumnIndex)] || 0)
    const targetColumnWidth = getRenderColumnWidth(column)
    const viewportLeft = body.scrollLeft
    const viewportRight = viewportLeft + body.clientWidth

    if (targetColumnOffset < viewportLeft) {
      body.scrollLeft = Math.max(0, Math.round(targetColumnOffset))
      handleBodyScroll(new Event('scroll'))
    } else if (targetColumnOffset + targetColumnWidth > viewportRight) {
      body.scrollLeft = Math.max(0, Math.round(targetColumnOffset + targetColumnWidth - body.clientWidth))
      handleBodyScroll(new Event('scroll'))
    }
  }

  const selector = `td[data-row-id="${escapeAttrSelector(rowId)}"][data-field="${escapeAttrSelector(field)}"]`
  const cell = gridRootRef.value?.querySelector(selector) as HTMLElement | null
  if (cell) {
    const cellBounds = cell.getBoundingClientRect()
    const bodyBounds = body.getBoundingClientRect()
    if (cellBounds.top < bodyBounds.top || cellBounds.bottom > bodyBounds.bottom) {
      cell.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }
  return true
}

const moveFindCursor = (direction: 1 | -1): GridFindMatch | null => {
  if (!findText.value.trim()) {
    return null
  }

  if (findMatches.value.length === 0) {
    rebuildFindMatches(findText.value)
  }

  const nextFindIndex = getNextGridFindIndex(
    activeFindIndex.value,
    findMatches.value.length,
    direction
  )
  if (nextFindIndex < 0) {
    activeFindIndex.value = -1
    return null
  }

  activeFindIndex.value = nextFindIndex

  const match = findMatches.value[activeFindIndex.value]
  scrollCellIntoView(match.rowId, match.field, match.sourceIndex ?? null)
  activeCell.value = { rowId: match.rowId, field: match.field }
  nextTick(() => {
    scrollCellIntoView(match.rowId, match.field, match.sourceIndex ?? null)
  })
  return {
    rowId: match.rowId,
    field: match.field
  }
}

const findNext = () => moveFindCursor(1)
const findPrev = () => moveFindCursor(-1)

const isFindMatch = (rowId: string | number, field: string) => {
  return findMatchKeySet.value.has(getGridFindMatchKey(rowId, field))
}

const isActiveFindMatch = (rowId: string | number, field: string) => {
  return activeFindMatchKey.value === getGridFindMatchKey(rowId, field)
}

const handleBodyScroll = (event: Event) => {
  const target = event.target as HTMLElement | null
  const effectiveTarget = target || bodyRef.value
  if (!effectiveTarget) {
    return
  }

  markCellRendererScrollActive()

  pendingBodyScrollTarget = effectiveTarget
  pendingBodyScrollTop = effectiveTarget.scrollTop
  pendingBodyScrollLeft = effectiveTarget.scrollLeft

  if (bodyScrollFrameId !== null) {
    return
  }

  bodyScrollFrameId = requestAnimationFrame(() => {
    bodyScrollFrameId = null

    const pendingTarget = pendingBodyScrollTarget
    if (!pendingTarget) {
      return
    }

    const maxScrollTop = Math.max(0, pendingTarget.scrollHeight - pendingTarget.clientHeight)
    if (domScrollableHeightRef.value !== maxScrollTop) {
      domScrollableHeightRef.value = maxScrollTop
    }
    const maxScrollLeft = Math.max(0, pendingTarget.scrollWidth - pendingTarget.clientWidth)
    const clampedScrollTop = Math.max(0, Math.min(maxScrollTop, pendingBodyScrollTop))
    const clampedScrollLeft = Math.max(0, Math.min(maxScrollLeft, pendingBodyScrollLeft))

    if (clampedScrollTop !== pendingBodyScrollTop) {
      pendingTarget.scrollTop = clampedScrollTop
    }
    if (clampedScrollLeft !== pendingBodyScrollLeft) {
      pendingTarget.scrollLeft = clampedScrollLeft
    }

    pendingBodyScrollTarget = null

    if (clampedScrollTop === lastBodyScrollTop && clampedScrollLeft === lastBodyScrollLeft) {
      return
    }

    lastBodyScrollTop = clampedScrollTop
    lastBodyScrollLeft = clampedScrollLeft

    if (virtualEnabled.value && virtualScrollTop.value !== clampedScrollTop) {
      virtualScrollTop.value = clampedScrollTop
    }
    if (columnVirtualEnabled.value && virtualScrollLeft.value !== clampedScrollLeft) {
      virtualScrollLeft.value = clampedScrollLeft
    }

    syncHeaderScrollLeft(clampedScrollLeft)

    if (props.rowModelType === 'server') {
      const effectiveScrollable = Math.max(1, maxScrollTop)
      const ratio = Math.max(0, Math.min(1, clampedScrollTop / effectiveScrollable))
      const logicalScrollable = Math.max(0, serverRowCount.value * virtualRowHeight.value - pendingTarget.clientHeight)
      const logicalTop = ratio * logicalScrollable
      const nearTopThreshold = virtualRowHeight.value * 8
      const isAtDomTop = clampedScrollTop <= virtualRowHeight.value * DOM_TOP_SNAP_ROWS
      const nearBottomThreshold = virtualRowHeight.value * 8
      const isAtDomBottom = maxScrollTop - clampedScrollTop <= virtualRowHeight.value * DOM_BOTTOM_SNAP_ROWS
      const isNearBottom = isAtDomBottom || logicalScrollable - logicalTop <= nearBottomThreshold
      const isNearTop = isAtDomTop || logicalTop <= nearTopThreshold
      const startIndex = isNearBottom
        ? Math.max(0, serverRowCount.value - (virtualVisibleCount.value + VIRTUAL_BUFFER_ROWS * 2))
        : isNearTop
          ? 0
        : Math.max(0, Math.floor(logicalTop / virtualRowHeight.value) - VIRTUAL_BUFFER_ROWS)
      const endIndex = isNearBottom
        ? serverRowCount.value
        : isNearTop
          ? Math.min(serverRowCount.value, virtualVisibleCount.value + VIRTUAL_BUFFER_ROWS * 2)
        : Math.min(serverRowCount.value, startIndex + virtualVisibleCount.value + VIRTUAL_BUFFER_ROWS * 2)

      const startBlock = Math.floor(startIndex / serverBlockSize.value)
      const endBlock = Math.floor(Math.max(0, endIndex - 1) / serverBlockSize.value)
      for (let block = startBlock; block <= endBlock; block += 1) {
        void loadServerBlock(block)
      }
    }
  })
}

const handleHeaderScroll = (event: Event) => {
  if (syncingHeaderFromBody) {
    return
  }

  const target = event.target as HTMLElement | null
  if (!target) {
    return
  }

  syncBodyScrollLeft(target.scrollLeft)
}

const toggleGroupField = (field: string) => {
  if (!canUseClientGrouping.value) {
    return
  }
  setInternalRowGroupFields(toggleGridRowGroupField(rowGroupFields.value, field))
}

const removeGroupField = (field: string) => {
  setInternalRowGroupFields(removeGridRowGroupField(rowGroupFields.value, field))
}

const clearGroupFields = () => {
  setInternalRowGroupFields(clearGridRowGroupFields())
}

const moveGroupField = (field: string, offset: -1 | 1) => {
  setInternalRowGroupFields(moveGridRowGroupField(rowGroupFields.value, field, offset))
}

const handlePanelGroupDragStart = (field: string, event: DragEvent) => {
  draggingPanelGroupField.value = field
  event.dataTransfer?.setData('text/plain', field)
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
  }
}

const handlePanelGroupDrop = (field: string, event: DragEvent) => {
  const source = draggingPanelGroupField.value || event.dataTransfer?.getData('text/plain') || ''
  draggingPanelGroupField.value = ''
  setInternalRowGroupFields(moveGridRowGroupFieldBefore(rowGroupFields.value, source, field))
}

const getHeaderActionGroupLabel = () => {
  return getGridHeaderGroupMenuActionLabel({
    field: headerActionMenu.value.field,
    columns: localColumns.value,
    rowGroupFields: rowGroupFields.value
  })
}

const getHeaderMenuGroupLabel = () => {
  return getGridHeaderGroupMenuActionLabel({
    field: headerMenu.value.field,
    columns: localColumns.value,
    rowGroupFields: rowGroupFields.value
  })
}

const closeHeaderMenu = () => {
  headerMenu.value = createClosedGridHeaderMenuState()
  const clearedFilterDraft = createClearedGridHeaderMenuFilterDraftState()
  headerMenuFilterInput.value = clearedFilterDraft.filterInput
  headerMenuFilterInputSecondary.value = clearedFilterDraft.filterInputSecondary
  headerMenuConditionOperator.value = clearedFilterDraft.conditionOperator
  headerMenuActiveTab.value = 'filter'
  headerMenuFilterSubTab.value = 'condition'
  headerMenuTextConditionRelation.value = clearedFilterDraft.textConditionRelation
  headerMenuTextConditionMode.value = clearedFilterDraft.textConditionMode
  headerMenuTextConditionInput.value = clearedFilterDraft.textConditionInput
  headerMenuSetFilterSearch.value = ''
  headerMenuSetFilterSource.value = resolveDefaultHeaderMenuSetFilterSource()
  headerMenuSetFilterSelection.value = new Set()
}

const closeHeaderActionMenu = () => {
  headerActionMenu.value = createClosedGridHeaderActionMenuState()
}

const closeContextMenu = () => {
  contextMenu.value = createClosedGridContextMenuState()
  clearContextMenuDepth()
}

const clearContextMenuDepth = () => {
  const emptyDepthState = createEmptyGridContextMenuDepthState()
  contextMenuOpenPath.value = emptyDepthState.openPath
  contextMenuSubmenus.value = emptyDepthState.submenus
}

const closeTransientMenus = () => {
  closeHeaderMenu()
  closeHeaderActionMenu()
  closeContextMenu()
}

const handleWindowBlur = () => {
  closeTransientMenus()
}

const handleDocumentVisibilityChange = () => {
  if (document.hidden) {
    closeTransientMenus()
  }
}

const MENU_CONTAINER_SELECTOR = '.zan-grid-context-menu, .zan-grid-header-menu, .zan-grid-header-action-menu'

const isMenuInteractionTarget = (target: EventTarget | null) => {
  if (!(target instanceof Node)) {
    return false
  }

  if (headerMenuRef.value?.contains(target) || headerActionMenuRef.value?.contains(target) || contextMenuRef.value?.contains(target)) {
    return true
  }

  const element = target instanceof Element ? target : target.parentElement
  return !!element?.closest(MENU_CONTAINER_SELECTOR)
}

const handleTransientMenuOutsideInteraction = (event: Event) => {
  if (event.type === 'focusin') {
    const root = gridRootRef.value
    const target = event.target as Node | null
    const elementTarget = event.target as HTMLElement | null
    if (root && target && root.contains(target)) {
      isGridInteractionActive.value = true
    } else if (!elementTarget?.closest('.zan-layer')) {
      isGridInteractionActive.value = false
    }
  }

  if (!headerMenu.value.visible && !headerActionMenu.value.visible && !contextMenu.value.visible) {
    return
  }

  if (isMenuInteractionTarget(event.target)) {
    return
  }

  closeTransientMenus()
}

const openHeaderMenu = (field: string, event: Event, defaultTab?: HeaderMenuTab) => {
  closeHeaderActionMenu()
  closeContextMenu()
  let x = 0
  let y = 0

  if (event instanceof MouseEvent) {
    x = event.clientX
    y = event.clientY
  } else {
    const target = event.target as HTMLElement | null
    const rect = target?.getBoundingClientRect()
    if (rect) {
      x = rect.left
      y = rect.bottom
    }
  }

  headerMenu.value = createOpenGridHeaderMenuState({
    field,
    x,
    y
  })

  const sourceField = resolveMenuSourceField(field)
  const column = localColumns.value.find(item => item.field === sourceField)
  if (column) {
    const openTabs = resolveGridHeaderMenuOpenTabs({
      field,
      column,
      defaultTab
    })
    headerMenuActiveTab.value = openTabs.activeTab
    headerMenuFilterSubTab.value = openTabs.filterSubTab

    const filterDraftState = resolveGridHeaderMenuFilterDraftState({
      column,
      numberCondition: column.type === 'number'
        ? resolveGridHeaderMenuNumberConditionState(filterModel.value.find(filter => filter.field === column.field && filter.type === 'number')?.value)
        : undefined,
      dateCondition: column.type === 'date'
        ? resolveGridHeaderMenuDateConditionState(filterModel.value.find(filter => filter.field === column.field && filter.type === 'date')?.value)
        : undefined,
      textCondition: column.type !== 'number' && column.type !== 'date' ? resolveTextFilterConditionState(column.field) : undefined,
      textInputValue: column.type !== 'number' && column.type !== 'date' ? getTextFilterValue(column.field) : '',
      numberRange: column.type === 'number' ? headerMenuNumberRange.value : null
    })
    headerMenuConditionOperator.value = filterDraftState.conditionOperator
    headerMenuFilterInput.value = filterDraftState.filterInput
    headerMenuFilterInputSecondary.value = filterDraftState.filterInputSecondary
    headerMenuTextConditionRelation.value = filterDraftState.textConditionRelation
    headerMenuTextConditionMode.value = filterDraftState.textConditionMode
    headerMenuTextConditionInput.value = filterDraftState.textConditionInput
    if (filterDraftState.filterSubTab) {
      headerMenuFilterSubTab.value = filterDraftState.filterSubTab
    }

    if (column.type === 'number') {
      headerMenuSetFilterSelection.value = new Set()
    } else if (column.type === 'date') {
      headerMenuSetFilterSelection.value = new Set()
    } else {
      headerMenuSetFilterSource.value = resolveDefaultHeaderMenuSetFilterSource()
      const selected = getSetFilterValueSet(column.field)
      const sourceOptions = getDistinctColumnValues(column.field)
      headerMenuSetFilterSelection.value = resolveGridHeaderMenuSetFilterSelection({
        optionValues: sourceOptions,
        selectedFromModel: selected
      })

      if (props.rowModelType === 'server' && headerMenuSetFilterSource.value === 'full') {
        void loadServerFullSetFilterOptions(column.field)
      }
    }
  }

  void nextTick(() => {
    if (!headerMenu.value.visible || headerMenu.value.field !== field) {
      return
    }
    const clamped = clampMenuPositionToElement(headerMenuRef.value, headerMenu.value.x, headerMenu.value.y)
    if (clamped.x !== headerMenu.value.x || clamped.y !== headerMenu.value.y) {
      headerMenu.value = updateGridHeaderMenuPositionState(headerMenu.value, clamped)
    }
  })
}

const openHeaderActionMenu = (field: string, event: Event) => {
  closeHeaderMenu()
  closeContextMenu()
  const isContextMenuEvent = event instanceof MouseEvent && event.type === 'contextmenu'
  const fallback = event instanceof MouseEvent ? { x: event.clientX, y: event.clientY } : { x: 0, y: 0 }
  const position = isContextMenuEvent
    ? clampFixedMenuPosition(fallback.x, fallback.y)
    : (() => {
        const currentTarget = event.currentTarget
        const trigger = currentTarget instanceof HTMLElement ? currentTarget : event.target as HTMLElement | null
        const rect = trigger?.getBoundingClientRect()
        return getGridHeaderActionMenuPosition(rect || null, fallback, getGridMenuViewport())
      })()

  headerActionMenu.value = createOpenGridHeaderActionMenuState({
    field,
    x: position.x,
    y: position.y
  })

  void nextTick(() => {
    if (!headerActionMenu.value.visible || headerActionMenu.value.field !== field) {
      return
    }
    const clamped = clampMenuPositionToElement(headerActionMenuRef.value, headerActionMenu.value.x, headerActionMenu.value.y)
    if (clamped.x !== headerActionMenu.value.x || clamped.y !== headerActionMenu.value.y) {
      headerActionMenu.value = updateGridHeaderMenuPositionState(headerActionMenu.value, clamped)
    }
  })
}

const applyHeaderMenuFilterInput = () => {
  const plan = resolveGridHeaderMenuFilterApplyPlan({
    column: currentHeaderMenuColumn.value,
    filterInput: headerMenuFilterInput.value,
    filterInputSecondary: headerMenuFilterInputSecondary.value,
    conditionOperator: headerMenuConditionOperator.value,
    textConditionRelation: headerMenuTextConditionRelation.value,
    textConditionMode: headerMenuTextConditionMode.value,
    textConditionInput: headerMenuTextConditionInput.value
  })
  if (!plan) {
    return
  }

  if (plan.kind === 'number') {
    handleColumnNumberFilter(
      plan.field,
      plan.value,
      plan.operator,
      plan.secondary
    )
    return
  }

  if (plan.kind === 'date') {
    handleColumnDateFilter(
      plan.field,
      plan.value,
      plan.operator,
      plan.secondary
    )
    return
  }

  if (plan.kind === 'textConditions') {
    handleColumnTextFilterConditions(
      plan.field,
      plan.relation,
      plan.conditions
    )
  }
}

const clearHeaderMenuFilter = () => {
  const result = resolveGridHeaderMenuFilterClearPlan(currentHeaderMenuColumn.value)
  if (!result) {
    return
  }

  const clearedFilterDraft = result.draft
  headerMenuFilterInput.value = clearedFilterDraft.filterInput
  headerMenuFilterInputSecondary.value = clearedFilterDraft.filterInputSecondary
  headerMenuConditionOperator.value = clearedFilterDraft.conditionOperator
  headerMenuTextConditionRelation.value = clearedFilterDraft.textConditionRelation
  headerMenuTextConditionMode.value = clearedFilterDraft.textConditionMode
  headerMenuTextConditionInput.value = clearedFilterDraft.textConditionInput

  if (result.plan.kind === 'number') {
    handleColumnNumberFilter(result.plan.field, result.plan.value)
  } else if (result.plan.kind === 'date') {
    handleColumnDateFilter(result.plan.field, result.plan.value)
  } else if (result.plan.kind === 'textConditions') {
    handleColumnTextFilterConditions(result.plan.field, result.plan.relation, result.plan.conditions)
  }
}

const toggleHeaderMenuSetFilterValue = (value: string, checked: boolean) => {
  headerMenuSetFilterSelection.value = toggleGridHeaderMenuSetFilterValue(
    headerMenuSetFilterSelection.value,
    value,
    checked
  )
}

const toggleHeaderMenuSetFilterAll = (checked: boolean) => {
  headerMenuSetFilterSelection.value = toggleGridHeaderMenuSetFilterVisibleValues(
    headerMenuSetFilterSelection.value,
    headerMenuVisibleSetFilterOptions.value,
    checked
  )
}

const invertHeaderMenuSetFilterVisible = () => {
  headerMenuSetFilterSelection.value = invertGridHeaderMenuSetFilterVisibleValues(
    headerMenuSetFilterSelection.value,
    headerMenuVisibleSetFilterOptions.value
  )
}

const getHeaderMenuNumberRangeText = () => {
  return getGridHeaderMenuNumberRangeText(headerMenuNumberRange.value)
}

const handleHeaderMenuNumberRangeInput = (edge: 'from' | 'to', value: string) => {
  const patch = resolveGridHeaderMenuNumberRangeDraftPatch(
    headerMenuNumberRange.value,
    edge,
    value,
    headerMenuNumberRangeFromValue.value,
    headerMenuNumberRangeToValue.value
  )
  if (!patch) {
    return
  }

  headerMenuConditionOperator.value = patch.conditionOperator
  headerMenuFilterInput.value = patch.filterInput
  headerMenuFilterInputSecondary.value = patch.filterInputSecondary
}

const setHeaderMenuSetFilterSource = (source: HeaderMenuSetFilterSource) => {
  const column = currentHeaderMenuColumn.value
  const plan = resolveGridHeaderMenuSetFilterSourceChangePlan({
    currentSource: headerMenuSetFilterSource.value,
    nextSource: source,
    column,
    showSetFilter: showHeaderMenuSetFilter.value,
    rowModelType: props.rowModelType,
    optionValues: column ? getDistinctColumnValues(column.field, source) : [],
    filterModel: filterModel.value,
    currentSelection: headerMenuSetFilterSelection.value
  })
  if (!plan) {
    return
  }

  headerMenuSetFilterSource.value = plan.source
  if (!plan.field || !plan.selection) {
    return
  }

  if (plan.shouldLoadServerFullOptions) {
    void loadServerFullSetFilterOptions(plan.field)
  }

  headerMenuSetFilterSelection.value = plan.selection
}

const applyHeaderMenuSetFilter = () => {
  const column = currentHeaderMenuColumn.value
  if (!column || !showHeaderMenuSetFilter.value) {
    return
  }

  applyColumnSetFilter(column.field, [...headerMenuSetFilterSelection.value])
}

const clearHeaderMenuSetFilter = () => {
  const column = currentHeaderMenuColumn.value
  if (!column || !showHeaderMenuSetFilter.value) {
    return
  }

  applyColumnSetFilter(column.field, [])
  headerMenuSetFilterSelection.value = createGridHeaderMenuSetFilterSelectionFromOptions(headerMenuSetFilterOptions.value)
}

const setColumnAggFunc = (field: string, agg: string) => {
  if (!field) {
    return
  }

  localColumns.value = updateGridColumnAggFunc(localColumns.value, field, agg as ColumnDef['aggFunc'] | '')

  if (props.rowModelType === 'server' && agg !== 'custom') {
    refreshServerData({ resetViewport: false })
  }
}

const setColumnAggFormula = (field: string, formula: string) => {
  localColumns.value = updateGridColumnAggFormula(localColumns.value, field, formula)
}

const setAggregateFormulaInputRef = (field: string, element: Element | null) => {
  if (!field) {
    return
  }
  if (element instanceof HTMLInputElement) {
    aggregateFormulaInputRefs.set(field, element)
    const pending = aggregateFormulaPendingSelectionRestore.value[field]
    if (pending) {
      void nextTick(() => {
        const nextInput = aggregateFormulaInputRefs.get(field)
        if (!nextInput || nextInput !== element) {
          return
        }
        nextInput.focus()
        nextInput.setSelectionRange(pending.start, pending.end)
        setAggregateFormulaStoredSelection(field, nextInput, pending.start, pending.end)
        aggregateFormulaPendingSelectionRestore.value = clearGridAggregateFormulaSelectionState(
          aggregateFormulaPendingSelectionRestore.value,
          field
        )
      })
    }
    return
  }
  aggregateFormulaInputRefs.delete(field)
}

const normalizeAggregateFormulaInputElement = (element: unknown): HTMLInputElement | null => {
  if (typeof window === 'undefined' || !(element instanceof Element)) {
    return null
  }
  return element instanceof window.HTMLInputElement ? element : null
}

const readAggregateFormulaStoredSelection = (input: HTMLInputElement | null) => {
  if (!input) {
    return null
  }
  const start = Number(input.dataset.aggregateCaretStart)
  const end = Number(input.dataset.aggregateCaretEnd)
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    return null
  }
  return {
    start,
    end
  }
}

const setAggregateFormulaStoredSelection = (
  field: string,
  input: HTMLInputElement | null,
  start: number,
  end: number
) => {
  aggregateFormulaSelectionState.value = setGridAggregateFormulaSelectionState(
    aggregateFormulaSelectionState.value,
    field,
    { start, end }
  )
  if (!input) {
    return
  }
  input.dataset.aggregateCaretStart = String(start)
  input.dataset.aggregateCaretEnd = String(end)
}

const queueAggregateFormulaSelectionRestore = (field: string, start: number, end: number) => {
  aggregateFormulaPendingSelectionRestore.value = setGridAggregateFormulaSelectionState(
    aggregateFormulaPendingSelectionRestore.value,
    field,
    { start, end }
  )
}

const captureAggregateFormulaSelection = (field: string, input: HTMLInputElement | null) => {
  if (!field || !input) {
    return
  }

  setAggregateFormulaStoredSelection(
    field,
    input,
    input.selectionStart ?? String(input.value || '').length,
    input.selectionEnd ?? String(input.value || '').length
  )
}

const insertAggregateFormulaToken = (field: string, token: string) => {
  if (!field || !token) {
    return
  }

  localColumns.value = localColumns.value.map((column) => {
    if (column.field !== field) {
      return column
    }

    const current = String(column.aggFormula || '')
    const input = aggregateFormulaInputRefs.get(field) || null
    const selection = readAggregateFormulaStoredSelection(input) || aggregateFormulaSelectionState.value[field]
    const next = insertAggregateFormulaTokenValue(current, token, {
      start: selection?.start ?? input?.selectionStart ?? current.length,
      end: selection?.end ?? input?.selectionEnd ?? current.length
    })
    if (!next) {
      return column
    }

    queueAggregateFormulaSelectionRestore(field, next.caret, next.caret)
    void nextTick(() => {
      const nextInput = aggregateFormulaInputRefs.get(field)
      if (!nextInput) {
        return
      }
      nextInput.focus()
      nextInput.setSelectionRange(next.caret, next.caret)
      setAggregateFormulaStoredSelection(field, nextInput, next.caret, next.caret)
      aggregateFormulaPendingSelectionRestore.value = clearGridAggregateFormulaSelectionState(
        aggregateFormulaPendingSelectionRestore.value,
        field
      )
    })

    setAggregateFormulaStoredSelection(field, input, next.caret, next.caret)

    return {
      ...column,
      aggFormula: next.formula
    }
  })
}

const handleAggregateVariableSelect = (field: string, input: HTMLSelectElement | null) => {
  if (!field || !input) {
    return
  }

  const token = String(input.value || '').trim()
  if (!token) {
    return
  }

  insertAggregateFormulaToken(field, token)
  input.value = ''
}

const clearAggregateFields = () => {
  localColumns.value = clearGridColumnAggregates(localColumns.value)

  if (props.rowModelType === 'server') {
    refreshServerData({ resetViewport: false })
  }
}

const applyHeaderMenuAggFunc = (agg: string) => {
  const target = resolveGridHeaderAggregateActionTarget(headerMenu.value.field, agg)
  if (!target) {
    return
  }

  setColumnAggFunc(target.field, target.aggFunc || '')
}

const handleHeaderDragStart = (field: string, event: DragEvent) => {
  draggingHeaderField.value = field
  clearCellRangeSelection()
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', field)
  }
}

const handleHeaderDrop = (targetField: string, event: DragEvent) => {
  const sourceField = draggingHeaderField.value || event.dataTransfer?.getData('text/plain') || ''
  draggingHeaderField.value = ''

  if (!sourceField || sourceField === targetField) {
    return
  }

  localColumns.value = moveColumnByField(localColumns.value, sourceField, targetField)
  emitColumnLayout()
}

const clearRowDragState = () => {
  rowDragState.value = null
}

const clearPointerRowDragState = () => {
  pointerRowDragState.value = null
}

const resolveRowDragSourceId = (event: DragEvent): string | number | null => {
  return resolveRowDragSourceIdFromState(rowDragState.value, event.dataTransfer?.getData('text/plain') || '')
}

const resolveRowDragDropPosition = (event: DragEvent): GridRowDragDropPosition => {
  const currentTarget = event.currentTarget as HTMLElement | null
  if (!currentTarget) {
    return 'after'
  }

  const bounds = currentTarget.getBoundingClientRect()
  return getGridRowDragDropPosition(event.clientY, bounds)
}

const handleRowDragStart = (row: any, rowId: string | number, event: DragEvent) => {
  if (!canRenderRowDragHandle(row)) {
    event.preventDefault()
    return
  }

  clearCellRangeSelection()
  clearRowSelectionDrag()
  rowDragState.value = buildInitialGridRowDragState(rowId)

  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.dropEffect = 'move'
    event.dataTransfer.setData('text/plain', String(rowId))
  }
}

const handleRowDragOver = (row: any, rowId: string | number, event: DragEvent) => {
  const sourceRowId = resolveRowDragSourceId(event)
  const target = {
    sourceRowId,
    targetRowId: rowId,
    targetHandleVisible: canRenderRowDragHandle(row)
  }
  if (!canTargetGridRowDrag(target)) {
    return
  }

  event.preventDefault()
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move'
  }

  rowDragState.value = buildTargetGridRowDragState(target.sourceRowId, rowId, resolveRowDragDropPosition(event))
}

const applyClientRowDragSort = (
  sourceRowId: string | number,
  targetRowId: string | number,
  dropPosition: GridRowDragDropPosition
) => {
  if (!canUseClientRowDragSort.value) {
    return false
  }

  const result = moveRowById({
    rows: localRows.value,
    sourceRowId,
    targetRowId,
    dropPosition,
    getRowId: resolveRowId
  })
  if (!result.moved) {
    return false
  }

  localRows.value = result.rows
  rowDragState.value = buildTargetGridRowDragState(sourceRowId, targetRowId, dropPosition)
  emitCurrentRowsUpdate()
  return true
}

const handleRowDrop = (row: any, rowId: string | number, event: DragEvent) => {
  const dragState = rowDragState.value
  const sourceRowId = resolveRowDragSourceId(event)
  closeContextMenu()
  const target = {
    sourceRowId,
    targetRowId: rowId,
    targetHandleVisible: canRenderRowDragHandle(row)
  }
  if (!canTargetGridRowDrag(target)) {
    clearRowDragState()
    return
  }

  event.preventDefault()
  const dropPosition = resolveGridRowDropPosition(dragState, rowId, resolveRowDragDropPosition(event))
  applyClientRowDragSort(target.sourceRowId, rowId, dropPosition)
  clearRowDragState()
}

const handleRowDragEnd = () => {
  clearRowDragState()
}

const findRowDragTargetFromPoint = (clientY: number) => {
  if (!bodyRef.value) {
    return null
  }

  const rowElements = Array.from(bodyRef.value.querySelectorAll('tbody tr'))
    .filter((element) => {
      return !element.classList.contains('zan-grid-virtual-spacer')
    })

  for (const rowElement of rowElements) {
    const bounds = rowElement.getBoundingClientRect()
    if (clientY < bounds.top || clientY > bounds.bottom) {
      continue
    }

    const rowIdAttr = rowElement.querySelector<HTMLElement>('td[data-row-id]')?.dataset.rowId
    if (!rowIdAttr) {
      continue
    }

    return {
      rowId: rowIdAttr,
      bounds
    }
  }

  return null
}

const updatePointerRowDragTarget = (event: MouseEvent) => {
  const dragState = pointerRowDragState.value
  if (!dragState) {
    return
  }

  const target = findRowDragTargetFromPoint(event.clientY)
  if (!target) {
    clearRowDragState()
    return
  }

  if (!canTargetGridRowDrag({
    sourceRowId: dragState.sourceRowId,
    targetRowId: target.rowId,
    targetHandleVisible: true
  })) {
    clearRowDragState()
    return
  }

  const dropPosition = getGridRowDragDropPosition(event.clientY, target.bounds)
  const moved = applyClientRowDragSort(dragState.sourceRowId, target.rowId, dropPosition)
  if (!moved) {
    rowDragState.value = buildTargetGridRowDragState(dragState.sourceRowId, target.rowId, dropPosition)
  }
}

const finalizePointerRowDrag = (event?: MouseEvent) => {
  const dragState = pointerRowDragState.value
  if (!dragState) {
    return
  }

  if (event) {
    updatePointerRowDragTarget(event)
  }

  clearPointerRowDragState()
  clearRowDragState()
}

function handlePointerRowDragMove(event: MouseEvent) {
  updatePointerRowDragTarget(event)
}

function handlePointerRowDragEnd(event: MouseEvent) {
  document.removeEventListener('mousemove', handlePointerRowDragMove)
  document.removeEventListener('mouseup', handlePointerRowDragEnd)
  finalizePointerRowDrag(event)
}

const beginPointerRowDrag = (row: any, rowId: string | number, event: MouseEvent) => {
  if (!canBeginGridPointerRowDrag({
    handleVisible: canRenderRowDragHandle(row),
    mouseButton: event.button
  })) {
    return
  }

  clearCellRangeSelection()
  clearRowSelectionDrag()
  const initialState = buildInitialGridPointerRowDragState(rowId)
  pointerRowDragState.value = initialState.pointerRowDragState
  rowDragState.value = initialState.rowDragState
  document.addEventListener('mousemove', handlePointerRowDragMove)
  document.addEventListener('mouseup', handlePointerRowDragEnd)
}

const setColumnWidth = (field: string, width: number) => {
  localColumns.value = updateGridColumnWidth({
    columns: localColumns.value,
    field,
    width,
    getColumnWidth
  })
}

const startColumnResize = (field: string, event: MouseEvent) => {
  const column = localColumns.value.find(item => item.field === field)
  if (!column) {
    return
  }

  clearCellRangeSelection()
  columnResizeState.value = {
    field,
    startX: event.clientX,
    startWidth: getColumnWidth(column)
  }
  pendingResizeClientX = event.clientX
}

const handleColumnResizeMove = (event: MouseEvent) => {
  if (!columnResizeState.value) {
    return
  }

  pendingResizeClientX = event.clientX
  if (resizeFrameId !== null) {
    return
  }

  resizeFrameId = requestAnimationFrame(() => {
    const state = columnResizeState.value
    const clientX = pendingResizeClientX

    if (state && typeof clientX === 'number') {
      const delta = clientX - state.startX
      const nextWidth = state.startWidth + delta
      setColumnWidth(state.field, nextWidth)
    }

    resizeFrameId = null
  })
}

const stopColumnResize = () => {
  const state = columnResizeState.value
  if (!state) return
  if (resizeFrameId !== null) {
    cancelAnimationFrame(resizeFrameId)
    resizeFrameId = null
    if (pendingResizeClientX !== null) {
      setColumnWidth(state.field, state.startWidth + pendingResizeClientX - state.startX)
    }
  }
  pendingResizeClientX = null
  columnResizeState.value = null
  emitColumnLayout()
}

const getVisibleColumnIndexByField = (field: string): number => {
  return renderColumns.value.findIndex(column => column.field === field)
}

const getSelectableVisibleRowsInRange = (startRowIndex: number, endRowIndex: number) => {
  return getGridSelectableVisibleRowsInRange(selectableVisibleRows.value, startRowIndex, endRowIndex)
}

const applyVisibleRowRangeSelection = (
  startRowIndex: number,
  endRowIndex: number,
  options?: { preserveExisting?: boolean; baseSelectedRowIds?: Array<string | number> }
) => {
  selectedRowIdSet.value = updateGridVisibleRangeSelectionSet(
    selectedRowIdSet.value,
    selectableVisibleRows.value,
    startRowIndex,
    endRowIndex,
    !!options?.preserveExisting,
    options?.baseSelectedRowIds
  )
  emitSelectionChange()
}

const clearRowSelectionDrag = () => {
  rowSelectionDragState.value = null
}

const beginRowNumberSelection = (
  row: any,
  rowId: string | number,
  rowIndex: number,
  event: MouseEvent
) => {
  if (!canBeginGridRowNumberSelection({
    syntheticRow: isSyntheticRowData(row),
    loadingRow: isLoadingRowData(row),
    mouseButton: event.button
  })) {
    return
  }

  if (cellRangeSelection.value) {
    clearCellRangeSelection()
  }

  event.preventDefault()
  activeCell.value = { rowId, field: '__row_number__' }

  if (isGridMultipleRowSelectionMode(props.rowSelection)) {
    const preserveExisting = event.ctrlKey || event.metaKey
    const baseSelectedRowIds = preserveExisting ? [...selectedRowIdSet.value] : []
    const anchorRowIndex = resolveGridRowRangeSelectionAnchorIndex(
      rowIndex,
      rowSelectionAnchorIndex.value,
      event.shiftKey
    )

    applyVisibleRowRangeSelection(anchorRowIndex, rowIndex, {
      preserveExisting,
      baseSelectedRowIds
    })

    rowSelectionDragState.value = {
      anchorRowIndex,
      preserveExisting,
      baseSelectedRowIds
    }
    rowSelectionAnchorIndex.value = anchorRowIndex
    return
  }

  selectedRowIdSet.value = new Set([rowId])
  rowSelectionAnchorIndex.value = rowIndex
  emitSelectionChange()
}

const extendRowNumberSelection = (rowIndex: number) => {
  const dragState = rowSelectionDragState.value
  if (!dragState) {
    return
  }

  applyVisibleRowRangeSelection(dragState.anchorRowIndex, rowIndex, {
    preserveExisting: dragState.preserveExisting,
    baseSelectedRowIds: dragState.baseSelectedRowIds
  })
}

const finalizeRowNumberSelection = () => {
  if (!rowSelectionDragState.value) {
    return
  }

  clearRowSelectionDrag()
}

const handleDocumentMouseDownForRange = (event: MouseEvent) => {
  const root = gridRootRef.value
  if (!root) {
    return
  }

  const target = event.target as Node | null
  const elementTarget = event.target as HTMLElement | null
  if (elementTarget?.closest('.zan-layer')) {
    return
  }

  if (!target || !root.contains(target)) {
    isGridInteractionActive.value = false
    suppressNextCellClickAfterRangeDrag.value = false
    clearCellRangeSelection()
    activeCell.value = null
    if (editingCell.value) {
      cancelCellEdit()
    }
    closeHeaderActionMenu()
    closeHeaderMenu()
    closeContextMenu()
    return
  }

  isGridInteractionActive.value = true

  if (!editingCell.value) {
    return
  }

  if (!elementTarget) {
    cancelCellEdit()
    return
  }

  if (isEditorInteractionTarget(elementTarget)) {
    return
  }

  const editingCellElement = root.querySelector(
    `td[data-row-id="${escapeAttrSelector(editingCell.value.rowId)}"][data-field="${escapeAttrSelector(editingCell.value.field)}"]`
  ) as HTMLElement | null

  if (!editingCellElement) {
    cancelCellEdit()
    return
  }

  if (editingCellElement.contains(elementTarget)) {
    return
  }

  const input = editingCellElement.querySelector('.zan-grid-cell-editor') as HTMLInputElement | null
  if (input) {
    commitCellEdit(editingCell.value.rowId, editingCell.value.field, input.value)
    return
  }

  const customEditorInput = editingCellElement.querySelector(
    '.zan-grid-cell-editor-host input, .zan-grid-cell-editor-host textarea, .zan-grid-cell-editor-host select'
  ) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null
  if (customEditorInput) {
    commitCellEdit(editingCell.value.rowId, editingCell.value.field, customEditorInput.value)
    return
  }

  cancelCellEdit()
}

const openContextMenuForRow = (row: any, index: number, event: MouseEvent) => {
  if (!canOpenGridContextMenu({
    syntheticRow: isSyntheticRowData(row),
    groupRow: isGroupRowData(row),
    loadingRow: isLoadingRowData(row)
  })) {
    return
  }

  const selectedRangeData = getSelectedRangeData()
  closeHeaderActionMenu()
  closeHeaderMenu()
  contextMenu.value = createOpenGridContextMenuState({
    x: event.clientX,
    y: event.clientY,
    rowId: resolveRowId(row, index),
    field: resolveGridContextMenuOpenField({
      field: null,
      groupRow: isGroupRowData(row),
      groupTreeField: groupTreeColumn.value?.field || null
    }),
    selectedRangeData
  })
  clearContextMenuDepth()
  void nextTick(() => {
    if (!contextMenu.value.visible) {
      return
    }
    const clamped = clampMenuPositionToElement(contextMenuRef.value, contextMenu.value.x, contextMenu.value.y)
    if (clamped.x !== contextMenu.value.x || clamped.y !== contextMenu.value.y) {
      contextMenu.value = updateGridContextMenuPositionState(contextMenu.value, clamped)
    }
  })
}

const openContextMenuForCell = (row: any, index: number, field: string, event: MouseEvent) => {
  if (!canOpenGridContextMenu({
    syntheticRow: isSyntheticRowData(row),
    groupRow: isGroupRowData(row),
    loadingRow: isLoadingRowData(row)
  })) {
    return
  }

  const selectedRangeData = getSelectedRangeData()
  closeHeaderActionMenu()
  closeHeaderMenu()
  contextMenu.value = createOpenGridContextMenuState({
    x: event.clientX,
    y: event.clientY,
    rowId: resolveRowId(row, index),
    field: resolveGridContextMenuOpenField({
      field,
      groupRow: isGroupRowData(row),
      groupTreeField: groupTreeColumn.value?.field || null
    }),
    selectedRangeData
  })
  clearContextMenuDepth()
  void nextTick(() => {
    if (!contextMenu.value.visible) {
      return
    }
    const clamped = clampMenuPositionToElement(contextMenuRef.value, contextMenu.value.x, contextMenu.value.y)
    if (clamped.x !== contextMenu.value.x || clamped.y !== contextMenu.value.y) {
      contextMenu.value = updateGridContextMenuPositionState(contextMenu.value, clamped)
    }
  })
}

const openContextMenuForEmpty = (event: MouseEvent) => {
  const selectedRangeData = getSelectedRangeData()
  closeHeaderActionMenu()
  closeHeaderMenu()
  contextMenu.value = createOpenGridContextMenuState({
    x: event.clientX,
    y: event.clientY,
    rowId: null,
    field: null,
    selectedRangeData
  })
  clearContextMenuDepth()
  void nextTick(() => {
    if (!contextMenu.value.visible) {
      return
    }
    const clamped = clampMenuPositionToElement(contextMenuRef.value, contextMenu.value.x, contextMenu.value.y)
    if (clamped.x !== contextMenu.value.x || clamped.y !== contextMenu.value.y) {
      contextMenu.value = updateGridContextMenuPositionState(contextMenu.value, clamped)
    }
  })
}

const handleBodyContextMenu = (event: MouseEvent) => {
  if (renderRows.value.length > 0) {
    return
  }
  openContextMenuForEmpty(event)
}

const contextMenuTargetColumn = computed(() => {
  return resolveGridContextMenuTargetColumn(contextMenu.value.field, renderColumns.value)
})

const contextMenuTargetRenderRow = computed(() => {
  return resolveGridContextMenuTargetRenderRow(contextMenu.value.rowId, renderRows.value)
})

const isContextMenuGroupTreeTarget = computed(() => {
  return isGridContextMenuGroupTreeTarget({
    column: contextMenuTargetColumn.value,
    groupTreeField: isGroupTreeField(contextMenu.value.field)
  })
})

const canPasteFromClipboard = computed(() => {
  return canPasteGridContextMenu({
    targetColumn: contextMenuTargetColumn.value,
    hasActiveCell: !!activeCell.value,
    selectedRangeCount: getSelectedRangeMatrices().length,
    isExcludedColumn: isStructuralColumn
  })
})

const canCutCurrentCell = computed(() => {
  return canCutGridContextMenu({
    isGroupTreeTarget: isContextMenuGroupTreeTarget.value,
    selectedRanges: getSelectedRangeMatrices(),
    activeCellContext: resolveSingleCellSelectionContext(),
    targetColumn: contextMenuTargetColumn.value,
    hasTargetRow: !!contextMenuTargetRenderRow.value
  })
})

const getPivotChartData = (): GridPivotChartData | null => {
  return buildPivotChartData({
    isPivotMode: isPivotMode.value,
    columns: pivotResultColumns.value,
    rows: processedPivotRows.value,
    isExcludedColumn: isStructuralColumn,
    isPivotRow: isPivotRowData
  })
}

const resolveCopyContext = () => {
  return resolveGridContextMenuCopyContext({
    selectedRanges: getSelectedRangeMatrices(),
    activeCellContext: resolveSingleCellSelectionContext(),
    targetRowItem: contextMenuTargetRenderRow.value,
    targetColumn: contextMenuTargetColumn.value,
    isExcludedRow: row => isSyntheticRowData(row) || isLoadingRowData(row),
    isExcludedColumn: isStructuralColumn
  })
}

const getContextMenuExtensionContext = (): GridContextMenuContext => {
  const rowItem = contextMenuTargetRenderRow.value
  return buildGridContextMenuExtensionContext({
    rowItem,
    rowId: contextMenu.value.rowId,
    field: contextMenu.value.field,
    column: contextMenuTargetColumn.value || null,
    selectedRangeData: contextMenu.value.selectedRangeData,
    fallbackSelectedRangeData: getSelectedRangeData()
  })
}

const contextMenuItems = computed<ContextMenuItem[]>(() => {
  const hasCopyRange = !!resolveCopyContext()
  const contextField = resolveMenuSourceField(contextMenu.value.field || '')
  const targetColumn = contextMenuTargetColumn.value
  const groupField = isContextMenuGroupTreeTarget.value ? resolveContextMenuGroupField() : ''
  const rowItem = contextMenuTargetRenderRow.value

  const customItems = resolveGridContextMenuCustomItems({
    customItems: props.customContextMenuItems,
    context: getContextMenuExtensionContext()
  })

  return buildGridContextMenuItems({
    isGroupTreeTarget: isContextMenuGroupTreeTarget.value,
    canShowGroupingItems: canShowGroupingMenuItems.value,
    groupField,
    groupLabel: getGroupingMenuFieldLabel(groupField),
    isGroupRow: !!rowItem && isGroupRowData(rowItem.row),
    groupRowCollapsed: !!rowItem && isGroupRowCollapsed(rowItem.row),
    rowGroupCount: rowGroupFields.value.length,
    hasCopyRange,
    canCut: canCutCurrentCell.value,
    canPaste: canPasteFromClipboard.value,
    contextField,
    sortableTarget: isSortableHeaderColumn(targetColumn),
    canOperateColumn: !!targetColumn && !isStructuralColumn(targetColumn),
    isGroupedField: !!contextField && rowGroupFields.value.includes(contextField),
    hasSortOnTarget: !!contextField && sortModel.value.some(item => item.field === contextField),
    canOpenColumnsPanel: canOpenSidePanel('columns'),
    customItems,
    customMode: props.customContextMenuMode
  })
})

const setContextMenuDepth = (depth: number) => {
  const nextState = truncateGridContextMenuDepthState({
    openPath: contextMenuOpenPath.value,
    submenus: contextMenuSubmenus.value
  }, depth)
  contextMenuOpenPath.value = nextState.openPath
  contextMenuSubmenus.value = nextState.submenus
}

const resolveContextSubmenuPosition = (anchor: DOMRect, itemCount: number) => {
  return getGridContextSubmenuPosition(anchor, itemCount, getGridMenuViewport())
}

const handleContextMenuItemEnter = (item: ContextMenuItem, depth: number, event: MouseEvent) => {
  const target = event.currentTarget
  const position = item.children?.length && !item.disabled && target instanceof HTMLElement
    ? resolveContextSubmenuPosition(target.getBoundingClientRect(), item.children.length)
    : null
  const nextState = resolveGridContextSubmenuEnterState({
    openPath: contextMenuOpenPath.value,
    submenus: contextMenuSubmenus.value,
    item,
    depth,
    position
  })
  contextMenuOpenPath.value = nextState.openPath
  contextMenuSubmenus.value = nextState.submenus
}

const getContextTargetRow = () => {
  return resolveGridContextMenuTargetLocalRow(contextMenu.value.rowId, localRows.value, resolveRowId)
}

const executeContextMenuAction = async (action: ContextMenuAction) => {
  const target = getContextTargetRow()
  const copyContext = resolveCopyContext()
  const contextField = resolveMenuSourceField(contextMenu.value.field || '')

  if (action === 'cut') {
    const copied = await copyCurrentSelection()
    const targetColumn = contextMenuTargetColumn.value
    if (copied) {
      clearCopiedCells()
    } else {
      const fallbackTarget = resolveGridContextMenuCutFallbackTarget({
        action,
        copied,
        target,
        targetColumn
      })
      if (fallbackTarget) {
        await copyTextToClipboard(fallbackTarget.value)
        updateRow(fallbackTarget.rowId, { [fallbackTarget.field]: '' })
      }
    }
    closeContextMenu()
    return
  }

  const copyTarget = resolveGridContextMenuCopyActionTarget({
    action,
    hasCopyContext: !!copyContext
  })
  if (copyTarget) {
    await copyCurrentSelection(copyTarget)
    closeContextMenu()
    return
  }

  const exportKind = resolveGridContextMenuExportAction(action)
  if (exportKind) {
    if (exportKind === 'csv') {
      exportCsvInternal()
    } else {
      exportExcelInternal()
    }
    closeContextMenu()
    return
  }

  if (action === 'paste') {
    const pasteTarget = resolveGridContextMenuPasteActionTarget({
      action,
      target,
      targetColumn: contextMenuTargetColumn.value
    })
    if (!pasteTarget) {
      closeContextMenu()
      return
    }
    const text = await readClipboardText()
    if (text) {
      pasteTextToRange(text, pasteTarget.rowId, pasteTarget.field)
    }
    closeContextMenu()
    return
  }

  const fieldActionTarget = resolveGridContextMenuFieldActionTarget({
    action,
    contextField,
    canShowGroupingItems: canShowGroupingMenuItems.value
  })
  if (fieldActionTarget) {
    if (fieldActionTarget.kind === 'sort') {
      setHeaderSort(fieldActionTarget.field, fieldActionTarget.direction)
    } else if (fieldActionTarget.kind === 'clearSort') {
      setSortModel(clearGridSortModelField(sortModel.value, fieldActionTarget.field))
    } else if (fieldActionTarget.kind === 'pinColumn') {
      setColumnPinned(fieldActionTarget.field, fieldActionTarget.pinned)
    } else if (fieldActionTarget.kind === 'autoSizeColumn') {
      autoSizeColumn(fieldActionTarget.field)
    } else if (fieldActionTarget.kind === 'toggleGroupField') {
      toggleGroupField(fieldActionTarget.field)
    }
    closeContextMenu()
    return
  }

  const globalIntent = resolveGridContextMenuGlobalActionTarget({
    action,
    canOpenColumnsPanel: canOpenSidePanel('columns')
  })
  if (globalIntent) {
    if (globalIntent === 'autoSizeAll') {
      autoSizeAllColumns()
    } else if (globalIntent === 'showColumns') {
      toggleSideBar('columns')
    } else if (globalIntent === 'resetColumns') {
      resetColumnState()
    }
    closeContextMenu()
    return
  }

  if (action === 'toggleGroupRow') {
    const rowItem = contextMenuTargetRenderRow.value
    const groupRowTarget = resolveGridContextMenuGroupRowActionTarget({
      action,
      rowItem,
      isGroupRow: !!rowItem && isGroupRowData(rowItem.row)
    })
    if (groupRowTarget) {
      toggleGroupRow(groupRowTarget.row)
    }
    closeContextMenu()
    return
  }

  const groupingActionTarget = resolveGridContextMenuGroupingActionTarget({
    action,
    groupField: resolveContextMenuGroupField(),
    canShowGroupingItems: canShowGroupingMenuItems.value
  })
  if (groupingActionTarget) {
    if (groupingActionTarget.kind === 'removeGroupField') {
      removeGroupField(groupingActionTarget.field)
    } else if (groupingActionTarget.kind === 'clearGroupFields') {
      clearGroupFields()
    }
    closeContextMenu()
    return
  }

  if (action === 'custom') {
    closeContextMenu()
    return
  }

  closeContextMenu()
}

const handleContextMenuItemClick = async (item: ContextMenuItem) => {
  const dispatch = resolveGridContextMenuClickDispatch(resolveGridContextMenuClickIntent(item))
  if (dispatch.kind === 'ignore') {
    return
  }
  if (dispatch.kind === 'custom') {
    props.onCustomContextMenuItemClick?.(dispatch.key, getContextMenuExtensionContext())
    closeContextMenu()
    return
  }
  await executeContextMenuAction(dispatch.action)
}

const setHeaderSort = (field: string, direction: SortDirection) => {
  setSortModel(setGridSortModelField(sortModel.value, field, direction))
}

const applyHeaderMenuAction = (action: GridHeaderMenuAction) => {
  const field = resolveMenuSourceField(headerMenu.value.field)
  if (!field) {
    return
  }

  const intent = resolveGridHeaderMenuActionIntent(action)

  if (intent.kind === 'sort') {
    const target = resolveGridHeaderMenuSortActionTarget({ intent, field })
    if (target?.kind === 'sort') {
      setHeaderSort(target.field, target.direction)
    }
    closeHeaderMenu()
    return
  }

  if (intent.kind === 'clearSort') {
    const target = resolveGridHeaderMenuSortActionTarget({ intent, field })
    if (target?.kind === 'clearSort') {
      setSortModel(clearGridSortModelField(sortModel.value, target.field))
    }
    closeHeaderMenu()
    return
  }

  if (intent.kind === 'toggleColumnHidden') {
    const toggle = resolveGridHeaderMenuColumnHiddenToggle({
      intent,
      field,
      columns: localColumns.value
    })
    if (toggle) {
      setColumnHidden(toggle.field, toggle.hidden)
    }
    closeHeaderMenu()
    return
  }

  if (intent.kind === 'pinColumn') {
    const target = resolveGridHeaderMenuFieldActionTarget({ intent, field })
    if (target?.kind === 'pinColumn') {
      setColumnPinned(target.field, target.pinned)
    }
    closeHeaderMenu()
    return
  }

  if (intent.kind === 'autoSizeColumn') {
    const target = resolveGridHeaderMenuFieldActionTarget({ intent, field })
    if (target?.kind === 'autoSizeColumn') {
      autoSizeColumn(target.field)
    }
    closeHeaderMenu()
    return
  }

  if (intent.kind === 'toggleGroupField') {
    const target = resolveGridHeaderMenuGroupingActionTarget({
      intent,
      field,
      canShowGroupingItems: canShowGroupingMenuItems.value
    })
    if (!target) {
      closeHeaderMenu()
      return
    }
    if (target.kind === 'toggleGroupField') {
      toggleGroupField(target.field)
    }
    closeHeaderMenu()
    return
  }

  if (intent.kind === 'clearGroupFields') {
    const target = resolveGridHeaderMenuGroupingActionTarget({
      intent,
      field,
      canShowGroupingItems: canShowGroupingMenuItems.value
    })
    if (!target) {
      closeHeaderMenu()
      return
    }
    clearGroupFields()
    closeHeaderMenu()
  }
}

const applyHeaderActionMenuAction = (action: GridHeaderActionMenuAction) => {
  const field = resolveMenuSourceField(headerActionMenu.value.field)
  if (!field) {
    return
  }

  const intent = resolveGridHeaderActionMenuActionIntent(action)

  if (intent.kind === 'showFilterMenu') {
    const actionField = headerActionMenu.value.field
    const filterTarget = resolveGridHeaderActionMenuFilterTarget({
      intent,
      actionField,
      sourceField: resolveMenuSourceField(actionField),
      columns: localColumns.value
    })
    if (!filterTarget) {
      closeHeaderActionMenu()
      return
    }
    const x = headerActionMenu.value.x
    const y = headerActionMenu.value.y
    closeHeaderActionMenu()
    openHeaderMenu(filterTarget.actionField, new MouseEvent('contextmenu', { clientX: x, clientY: y }))
    headerMenuActiveTab.value = 'filter'
    headerMenuFilterSubTab.value = filterTarget.filterSubTab
    return
  }

  if (intent.kind === 'sort') {
    const target = resolveGridHeaderMenuSortActionTarget({ intent, field })
    if (target?.kind === 'sort') {
      setHeaderSort(target.field, target.direction)
    }
    closeHeaderActionMenu()
    return
  }

  if (intent.kind === 'pinColumn') {
    const target = resolveGridHeaderMenuFieldActionTarget({ intent, field })
    if (target?.kind === 'pinColumn') {
      setColumnPinned(target.field, target.pinned)
    }
    closeHeaderActionMenu()
    return
  }

  if (intent.kind === 'autoSizeColumn') {
    const target = resolveGridHeaderMenuFieldActionTarget({ intent, field })
    if (target?.kind === 'autoSizeColumn') {
      autoSizeColumn(target.field)
    }
    closeHeaderActionMenu()
    return
  }

  if (intent.kind === 'setConditionalFormat') {
    const target = resolveGridHeaderActionMenuConditionalFormatTarget({
      intent,
      field,
      column: currentHeaderActionColumn.value,
      isSpecialColumn
    })
    if (target) {
      setColumnConditionalFormat(target.field, target.preset)
    }
    closeHeaderActionMenu()
    return
  }

  if (intent.kind === 'toggleGroupField') {
    const target = resolveGridHeaderMenuGroupingActionTarget({
      intent,
      field,
      canShowGroupingItems: canShowGroupingMenuItems.value
    })
    if (!target) {
      closeHeaderActionMenu()
      return
    }
    if (target.kind === 'toggleGroupField') {
      toggleGroupField(target.field)
    }
    closeHeaderActionMenu()
    return
  }

  if (intent.kind === 'clearGroupFields') {
    const target = resolveGridHeaderMenuGroupingActionTarget({
      intent,
      field,
      canShowGroupingItems: canShowGroupingMenuItems.value
    })
    if (!target) {
      closeHeaderActionMenu()
      return
    }
    clearGroupFields()
    closeHeaderActionMenu()
    return
  }

  const globalIntent = resolveGridHeaderActionMenuGlobalActionTarget({
    intent,
    canOpenColumnsPanel: canOpenSidePanel('columns')
  })
  if (globalIntent) {
    if (globalIntent === 'autoSizeAll') {
      autoSizeAllColumns()
    } else if (globalIntent === 'showColumns') {
      toggleSideBar('columns')
    } else if (globalIntent === 'resetColumns') {
      resetColumnState()
    }
    closeHeaderActionMenu()
    return
  }
}

const toggleSort = (field: string) => {
  setSortModel(toggleGridSortModelField(sortModel.value, field))
}

const handleCellClick = (
  row: any,
  rowId: string | number,
  rowIndex: number,
  column: ColumnDef,
  event: MouseEvent
) => {
  const structuralAction = resolveGridCellClickStructuralAction(column, isGroupRowData(row))
  if (structuralAction === 'ignore') {
    return
  }
  if (structuralAction === 'toggleTree') {
    toggleTreeRowByData(row, rowIndex)
    return
  }
  if (structuralAction === 'toggleDetail') {
    toggleDetailRowByData(row, rowIndex)
    return
  }
  if (structuralAction === 'toggleGroup') {
    toggleGroupRow(row)
    return
  }

  const inSelectedRange = isCellInSelectedRange(rowIndex, column.field)
  if (shouldSuppressGridCellClickAfterRangeDrag({
    suppressNextClick: suppressNextCellClickAfterRangeDrag.value,
    hasCellRangeSelection: !!cellRangeSelection.value,
    inSelectedRange
  })) {
    suppressNextCellClickAfterRangeDrag.value = false
    return
  }

  activeCell.value = { rowId, field: column.field }
  emit('cellClick', row, column, event)

  if (shouldClearGridCellRangeOnCellClick({
    hasCellRangeSelection: !!cellRangeSelection.value,
    inSelectedRange
  })) {
    clearCellRangeSelection()
  }

  if (!canStartGridCellEditorFromClick({
    editable: column.editable !== false,
    hasCellEditor: !!column.cellEditor,
    cellRangeDragActive: cellRangeDragActive.value,
    altKey: event.altKey,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    shiftKey: event.shiftKey
  })) {
    return
  }

  startCellEdit(rowId, column.field)
}

const handleRowNumberCellClick = (
  row: any,
  rowId: string | number,
  rowIndex: number,
  event: MouseEvent
) => {
  const column = rowNumberColumn.value
  if (!canClickGridRowNumberCell({
    syntheticRow: isSyntheticRowData(row),
    loadingRow: isLoadingRowData(row),
    hasRowNumberColumn: !!column
  }) || !column) {
    return
  }

  if (cellRangeSelection.value) {
    clearCellRangeSelection()
  }

  activeCell.value = { rowId, field: column.field }
  rowSelectionAnchorIndex.value = rowIndex
  emit('cellClick', row, column, event)
}

const isGroupRowCollapsed = (row: any) => {
  return isGridGroupRowCollapsed(row, collapsedGroupKeys.value)
}

const toggleGroupRow = (row: any) => {
  if (!isGroupRowData(row)) {
    return
  }

  collapsedGroupKeys.value = toggleGridCollapsedGroupKeySet(collapsedGroupKeys.value, row)
}

const getGroupTreeLabel = (row: any, column: ColumnDef) => {
  return getGroupTreeLabelFromState(row, column, localColumns.value, activeGroupTreeField.value)
}

const getGroupRowFieldDisplayValue = (row: any, column: ColumnDef) => {
  if (!isGroupRowData(row)) {
    return ''
  }

  const groupValue = getGroupRowValueForField(row, column.field)
  if (groupValue !== undefined) {
    return groupValue ?? ''
  }

  return ''
}

const getGroupTreeButtonStyle = (row: any) => {
  return getGroupTreeButtonStyleFromState(row)
}

const getTreeToggleButtonStyle = (row: any) => {
  return getTreeToggleButtonStyleFromState(row)
}

const detailColumns = computed(() => props.detailColumns || [])

const detailTableStyle = computed(() => {
  return getDetailTableStyleFromColumns(detailColumns.value)
})

const getDetailCellStyle = (row: any) => {
  return getDetailCellStyleFromState(row, props.detailRowHeight)
}

const getDetailCellValue = (row: any, column: MasterDetailColumnDef) => {
  return getMasterDetailCellValue(row, column)
}

const getDetailJson = (row: any) => {
  return getMasterDetailJson(row)
}

const isTreeRowExpanded = (row: any, index: number) => {
  const rowId = resolveRowId(row, index)
  return expandedTreeRowIds.value.has(rowId)
}

const isDetailExpanded = (row: any, index: number) => {
  const rowId = resolveRowId(row, index)
  return expandedDetailRowIds.value.has(rowId)
}

const updateTreeRowExpandedState = (rowId: string | number, expanded: boolean) => {
  expandedTreeRowIds.value = updateTreeExpandedRowIdSet(expandedTreeRowIds.value, rowId, expanded)
}

const updateDetailRowExpandedState = (rowId: string | number, expanded: boolean) => {
  expandedDetailRowIds.value = updateMasterDetailExpandedRowIdSet(expandedDetailRowIds.value, rowId, expanded)
}

const toggleTreeRowByData = (row: any, index: number) => {
  if (!props.treeData || !canRenderTreeToggle(row)) {
    return
  }
  const rowId = resolveRowId(row, index)
  updateTreeRowExpandedState(rowId, !expandedTreeRowIds.value.has(rowId))
}

const toggleDetailRowByData = (row: any, index: number) => {
  if (!props.masterDetail || !canRenderDetailToggle(row)) {
    return
  }
  const rowId = resolveRowId(row, index)
  updateDetailRowExpandedState(rowId, !expandedDetailRowIds.value.has(rowId))
}

const expandTreeRow = (rowId: string | number) => {
  if (!props.treeData) {
    return
  }
  updateTreeRowExpandedState(rowId, true)
}

const collapseTreeRow = (rowId: string | number) => {
  if (!props.treeData) {
    return
  }
  updateTreeRowExpandedState(rowId, false)
}

const toggleTreeRow = (rowId: string | number) => {
  if (!props.treeData) {
    return
  }
  updateTreeRowExpandedState(rowId, !expandedTreeRowIds.value.has(rowId))
}

const expandDetailRow = (rowId: string | number) => {
  if (!props.masterDetail) {
    return
  }
  updateDetailRowExpandedState(rowId, true)
}

const collapseDetailRow = (rowId: string | number) => {
  if (!props.masterDetail) {
    return
  }
  updateDetailRowExpandedState(rowId, false)
}

const toggleDetailRow = (rowId: string | number) => {
  if (!props.masterDetail) {
    return
  }
  updateDetailRowExpandedState(rowId, !expandedDetailRowIds.value.has(rowId))
}

const toggleGroupRowSelection = (row: GroupRow | any, checked: boolean) => {
  const { leafRowIds } = getGroupRowSelectionState(row)
  if (leafRowIds.length === 0) {
    return
  }

  selectedRowIdSet.value = updateGridGroupSelectionSet(selectedRowIdSet.value, leafRowIds, checked)
}

const toggleRowSelection = (row: any, rowId: string | number, index: number, checked: boolean) => {
  const action = resolveGridRowSelectionToggleAction({
    loadingRow: isLoadingRowData(row),
    groupRow: isGroupRowData(row),
    syntheticRow: isSyntheticRowData(row),
    clientGroupingSelectionEnabled: isClientGroupingSelectionEnabled.value,
    groupFooter: !!row?.__groupFooter
  })

  if (action === 'ignore') {
    return
  }

  if (action === 'toggleGroup') {
    toggleGroupRowSelection(row, checked)
    activeCell.value = { rowId, field: '__selection__' }
    emitSelectionChange()
    return
  }

  if (props.rowModelType === 'server') {
    if (serverSelectAllActive.value) {
      const nextDeselected = new Set(serverDeselectedRowIdSet.value)
      if (checked) {
        nextDeselected.delete(rowId)
      } else {
        nextDeselected.add(rowId)
      }
      serverDeselectedRowIdSet.value = nextDeselected
    } else {
      const nextSelected = new Set(selectedRowIdSet.value)
      if (checked) {
        if (props.rowSelection === 'multiple' || props.rowSelection === true) {
          nextSelected.add(rowId)
        } else {
          nextSelected.clear()
          nextSelected.add(rowId)
        }
      } else {
        nextSelected.delete(rowId)
      }
      selectedRowIdSet.value = nextSelected
    }
    activeCell.value = { rowId, field: '__selection__' }
    emitSelectionChange()
    return
  }

  if (props.treeData) {
    selectedRowIdSet.value = updateTreeSelection({
      rootRows: localRows.value,
      childrenField: props.treeChildrenField,
      expandedKeys: expandedTreeRowIds.value,
      getRowId: resolveRowId,
      selectedRowIds: selectedRowIdSet.value,
      row,
      checked
    })
    activeCell.value = { rowId, field: '__selection__' }
    emitSelectionChange()
    return
  }

  selectedRowIdSet.value = updateGridRowSelectionSet(
    selectedRowIdSet.value,
    rowId,
    checked,
    props.rowSelection === 'multiple' || props.rowSelection === true
  )
  activeCell.value = { rowId, field: '__selection__' }
  emitSelectionChange()
}

const toggleVisibleRowSelection = (checked: boolean) => {
  if (!selectionColumn.value) {
    return
  }

  if (props.rowModelType === 'server') {
    serverSelectAllActive.value = checked
    selectedRowIdSet.value = new Set()
    serverDeselectedRowIdSet.value = new Set()
    emitSelectionChange()
    return
  }

  const targetRows = selectableHeaderRows.value
  selectedRowIdSet.value = updateGridVisibleSelectionSet(selectedRowIdSet.value, targetRows, checked)
  emitSelectionChange()
}

const isActiveCell = (rowId: string | number, field: string) => {
  return isGridActiveCell(activeCell.value, rowId, field)
}

const emitSelectionChange = () => {
  emit('selectionChange', getSelectedRows())
}

const getSelectedRows = () => {
  if (props.rowModelType === 'server') {
    if (serverSelectAllActive.value) {
      return getLoadedServerRows().filter((row, index) => {
        const rowId = resolveRowId(row, index)
        return !serverDeselectedRowIdSet.value.has(rowId)
      })
    }
    const selected = new Set(selectedRowIdSet.value)
    const rows: any[] = []
    serverBlockCache.value.forEach((blockRows, blockIndex) => {
      blockRows.forEach((row, rowIndex) => {
        const rowId = resolveRowId(row, blockIndex * serverBlockSize.value + rowIndex)
        if (selected.has(rowId)) {
          rows.push(row)
        }
      })
    })
    return rows
  }

  return clientSelectedRows.value.slice()
}

const handleRowClick = (row: any, index: number, event: MouseEvent) => {
  const action = resolveGridRowClickAction({
    groupRow: isGroupRowData(row),
    detailRow: isDetailRowData(row),
    loadingRow: isLoadingRowData(row)
  })

  if (action === 'toggleGroup') {
    collapsedGroupKeys.value = toggleGridCollapsedGroupKeySet(collapsedGroupKeys.value, row)
    return
  }

  if (action === 'ignore') {
    return
  }

  if (cellRangeSelection.value) {
    clearCellRangeSelection()
  }

  const rowId = resolveRowId(row, index)

  if (isGridMultipleRowSelectionMode(props.rowSelection)) {
    if (props.rowModelType === 'server') {
      if (serverSelectAllActive.value) {
        const nextDeselected = new Set(serverDeselectedRowIdSet.value)
        if (nextDeselected.has(rowId)) {
          nextDeselected.delete(rowId)
        } else {
          nextDeselected.add(rowId)
        }
        serverDeselectedRowIdSet.value = nextDeselected
      } else {
        const next = new Set(selectedRowIdSet.value)
        if (next.has(rowId)) {
          next.delete(rowId)
        } else {
          next.add(rowId)
        }
        selectedRowIdSet.value = next
      }
      emit('rowClick', row, event)
      emitSelectionChange()
      return
    }

    if (props.treeData) {
      selectedRowIdSet.value = updateTreeSelection({
        rootRows: localRows.value,
        childrenField: props.treeChildrenField,
        expandedKeys: expandedTreeRowIds.value,
        getRowId: resolveRowId,
        selectedRowIds: selectedRowIdSet.value,
        row,
        checked: !selectedRowIdSet.value.has(rowId)
      })
    } else {
      selectedRowIdSet.value = updateGridRowClickSelectionSet(selectedRowIdSet.value, rowId, props.rowSelection)
    }
  } else {
    selectedRowIdSet.value = updateGridRowClickSelectionSet(selectedRowIdSet.value, rowId, props.rowSelection)
  }

  emit('rowClick', row, event)
  emitSelectionChange()
}

const getPinnedBottomCellValue = (column: ColumnDef) => {
  return getPinnedBottomAggregateCellValue(column, pinnedBottomValueMap.value)
}

const getPinnedBottomCellText = (column: ColumnDef) => {
  return getPinnedBottomAggregateDisplayText(column, pinnedBottomValueMap.value)
}

const getPinnedBottomCellTooltip = (column: ColumnDef) => {
  return getPinnedBottomAggregateTooltipText(column, pinnedBottomValueMap.value)
}

const buildCellRendererParams = (
  row: any,
  rowId: string | number,
  rowIndex: number,
  column: ColumnDef
): CellRendererParams => {
  const effectiveValue = getEffectiveCellValue(row, column.field, rowId)
  const formattedValue = formatCell(row, column, rowId)
  return {
    value: effectiveValue,
    formattedValue,
    row,
    column,
    rowId,
    rowIndex
  }
}

const buildCellRendererProps = (
  row: any,
  rowId: string | number,
  rowIndex: number,
  column: ColumnDef
) => {
  const params = buildCellRendererParams(row, rowId, rowIndex, column)
  const extra = typeof column.cellRendererProps === 'function'
    ? column.cellRendererProps(params)
    : (column.cellRendererProps || {})
  return {
    ...params,
    ...extra
  }
}

const isCellRendererInViewport = (rowIndex: number, column: ColumnDef) => {
  return isGridCellRendererInViewport(rowIndex, column, {
    limitCellRenderersToViewport: props.limitCellRenderersToViewport,
    virtualEnabled: virtualEnabled.value,
    viewportRowStartIndex: viewportRowStartIndex.value,
    viewportRowEndIndex: viewportRowEndIndex.value,
    columnVirtualEnabled: columnVirtualEnabled.value,
    centerViewportColumnFieldSet: centerViewportColumnFieldSet.value
  })
}

const shouldRenderCellRenderer = (rowIndex: number, column: ColumnDef) => {
  return shouldRenderGridCellRenderer(rowIndex, column, {
    deferCellRenderersOnScroll: props.deferCellRenderersOnScroll,
    cellRendererScrollActive: cellRendererScrollActive.value,
    limitCellRenderersToViewport: props.limitCellRenderersToViewport,
    virtualEnabled: virtualEnabled.value,
    viewportRowStartIndex: viewportRowStartIndex.value,
    viewportRowEndIndex: viewportRowEndIndex.value,
    columnVirtualEnabled: columnVirtualEnabled.value,
    centerViewportColumnFieldSet: centerViewportColumnFieldSet.value
  })
}

const shouldRenderCellRendererForRow = (row: any, rowIndex: number, column: ColumnDef) => {
  return shouldRenderGridCellRendererForRow(rowIndex, column, {
    deferCellRenderersOnScroll: props.deferCellRenderersOnScroll,
    cellRendererScrollActive: cellRendererScrollActive.value,
    limitCellRenderersToViewport: props.limitCellRenderersToViewport,
    virtualEnabled: virtualEnabled.value,
    viewportRowStartIndex: viewportRowStartIndex.value,
    viewportRowEndIndex: viewportRowEndIndex.value,
    columnVirtualEnabled: columnVirtualEnabled.value,
    centerViewportColumnFieldSet: centerViewportColumnFieldSet.value,
    isSyntheticRow: isSyntheticRowData(row),
    isLoadingRow: isLoadingRowData(row)
  })
}

const shouldRenderSparklineCell = (row: any, column: ColumnDef) => {
  return shouldRenderGridSparklineCell(column, {
    isSpecialColumn: isSpecialColumn(column),
    isSyntheticRow: isSyntheticRowData(row),
    isLoadingRow: isLoadingRowData(row)
  })
}

const getCellRendererFallbackContent = (
  row: any,
  rowId: string | number,
  rowIndex: number,
  column: ColumnDef
) => {
  if (column.cellRendererScrollFallback) {
    return column.cellRendererScrollFallback(buildCellRendererParams(row, rowId, rowIndex, column))
  }

  return formatCell(row, column)
}

const getConditionalFormatNumericValue = (row: any, column: ColumnDef | null | undefined) => {
  return getGridConditionalFormatNumericValue(row, column, {
    isSpecialColumn,
    isExcludedRow: row => isSyntheticRowData(row) || isLoadingRowData(row)
  })
}

const shouldRenderConditionalFormatCell = (
  row: any,
  column: ColumnDef | null | undefined,
  allowCellRendererFallback = false
) => {
  if (!column || (column.cellRenderer && !allowCellRendererFallback)) {
    return false
  }

  return shouldRenderGridConditionalFormatCell(row, column, conditionalFormatColumnStats.value, {
    allowCellRendererFallback,
    isSpecialColumn,
    isExcludedRow: row => isSyntheticRowData(row) || isLoadingRowData(row)
  })
}

const resolveConditionalFormat = (
  column: ColumnDef | null | undefined,
  row: any,
  allowCellRendererFallback = false
) => {
  return resolveGridConditionalFormats(row, column, conditionalFormatColumnStats.value, {
    allowCellRendererFallback,
    isSpecialColumn,
    isExcludedRow: row => isSyntheticRowData(row) || isLoadingRowData(row)
  })
}

const getConditionalFormatStats = (column: ColumnDef | null | undefined, row: any): ConditionalFormatValueStats | null => {
  return getGridConditionalFormatStats(row, column, conditionalFormatColumnStats.value, {
    isSpecialColumn,
    isExcludedRow: row => isSyntheticRowData(row) || isLoadingRowData(row)
  })
}

const shouldSuppressConditionalFormatBackground = (
  row: any,
  rowId: string | number,
  sourceIndex: number,
  column: ColumnDef | null | undefined
) => {
  return shouldSuppressGridConditionalFormatBackground(row, column, {
    rowSelected: isRowVisualSelectionActive(row, rowId),
    rangeSelected: column ? isCellInSelectedRange(sourceIndex, column.field) : false,
    activeCell: column ? isActiveCell(rowId, column.field) : false
  })
}

const getCellDisplayContent = (
  row: any,
  rowId: string | number,
  rowIndex: number,
  column: ColumnDef
) => {
  const pageIndexOffset = pagination.value.enabled
    ? Math.max(0, (currentPage.value - 1) * pagination.value.pageSize)
    : Math.max(0, Number(props.rowNumberOffset || 0))

  return getGridCellDisplayContent({
    row,
    rowId,
    rowIndex,
    pageIndexOffset,
    column,
    isExcludedRow: row => isSyntheticRowData(row) || isLoadingRowData(row),
    shouldRenderCellRenderer: shouldRenderCellRendererForRow,
    getCellRendererFallbackContent,
    formatCell: (targetRow, targetColumn) => formatCell(targetRow, targetColumn, rowId)
  })
}

const buildCellEditorParams = (
  row: any,
  rowId: string | number,
  rowIndex: number,
  column: ColumnDef
): CellEditorParams => {
  const base = buildCellRendererParams(row, rowId, rowIndex, column)
  return {
    ...base,
    commit: (value: any) => commitCellEdit(rowId, column.field, value, column),
    cancel: cancelCellEdit
  }
}

const buildCellEditorProps = (
  row: any,
  rowId: string | number,
  rowIndex: number,
  column: ColumnDef
) => {
  const params = buildCellEditorParams(row, rowId, rowIndex, column)
  const extra = typeof column.cellEditorProps === 'function'
    ? column.cellEditorProps(params)
    : (column.cellEditorProps || {})
  return {
    ...params,
    ...extra
  }
}

const formatCell = (row: any, column: ColumnDef, rowId?: string | number) => {
  if (column.kind === 'groupTree') {
    if (isGroupRowData(row)) {
      return getGroupTreeLabel(row, column)
    }
    const sourceField = resolveGroupTreeSourceField(column.field || activeGroupTreeField.value)
    if (!sourceField) {
      return ''
    }
    return getEffectiveCellValue(row, sourceField, rowId) ?? ''
  }

  if (column.kind === 'rowNumber' || column.kind === 'selection' || column.kind === 'treeToggle' || column.kind === 'detailToggle') {
    return ''
  }

  if (isLoadingRowData(row)) {
    return column === renderColumns.value[0] ? '加载中…' : ''
  }

  if (isDetailRowData(row)) {
    if (column === renderColumns.value[0]) {
      return JSON.stringify(row.__detailData ?? {})
    }
    return ''
  }

  if (isGroupRowData(row)) {
    const aggregateValue = row.__groupAgg?.[column.field]
    if (aggregateValue !== undefined && aggregateValue !== null) {
      return aggregateValue
    }
    if (column.aggFunc === 'custom' && column.aggFormula) {
      const customValue = evaluateCustomAggregateFormula(column.aggFormula, row.__groupAgg || {})
      return customValue ?? ''
    }
    return getGroupRowFieldDisplayValue(row, column)
  }

  if (isPivotRowData(row)) {
    const value = row?.[column.field]
    if (column.formatter) {
      return column.formatter(value, row)
    }
    return value ?? ''
  }

  if (isTreeRowData(row)) {
    const rawValue = getEffectiveCellValue(row, column.field, rowId)
    if (column.formatter) {
      return column.formatter(rawValue, row)
    }
    return rawValue ?? ''
  }

  const value = getEffectiveCellValue(row, column.field, rowId)
  if (column.formatter) {
    return column.formatter(value, row)
  }
  return value
}

const {
  getExportRows,
  getExportColumns,
  exportCsvInternal,
  exportExcelInternal
} = useGridExport({
  getRowModelType: () => props.rowModelType,
  getLoadedServerRows,
  processedRows,
  isPivotMode,
  localColumns,
  pivotResultColumns,
  renderColumns,
  activeGroupTreeField,
  isStructuralColumn,
  formatCell,
  exportHeaderGroupRows
})

const findInGrid = (text: string, direction: 1 | -1 = 1): GridFindMatch | null => {
  findText.value = text
  rebuildFindMatches(text)

  if (findMatches.value.length === 0) {
    activeFindIndex.value = -1
    return null
  }

  if (activeFindIndex.value < 0 || activeFindIndex.value >= findMatches.value.length) {
    activeFindIndex.value = direction === 1 ? -1 : 0
  }

  return moveFindCursor(direction)
}

const getState = (): GridState => {
  return {
    columns: buildGridColumnStateSnapshot(localColumns.value),
    sortModel: cloneSortModelItems(sortModel.value),
    filterModel: cloneFilterModelItems(filterModel.value),
    advancedFilterModel: cloneAdvancedFilterModel(advancedFilterModel.value),
    quickFilterText: quickFilterText.value,
    rowGroupFields: [...rowGroupFields.value],
    pivotFields: [...pivotFields.value],
    collapsedGroupKeys: [...collapsedGroupKeys.value],
    expandedTreeRowIds: [...expandedTreeRowIds.value],
    expandedDetailRowIds: [...expandedDetailRowIds.value],
    sideBar: {
      visible: resolvedSideBarConfig.value.enabled && sideBarVisible.value,
      activePanel: resolvedSideBarConfig.value.enabled ? activeSidePanel.value : null
    },
    batchEditActive: batchEditActive.value,
    selection: {
      selectedRowIds: [...selectedRowIdSet.value]
    }
  }
}

const applyState = (state: Partial<GridState> | null | undefined) => {
  if (!state) {
    return
  }

  if (state.columns) {
    localColumns.value = applyGridColumnStateSnapshot(localColumns.value, state.columns)
  }

  if (state.sortModel) {
    sortModel.value = cloneSortModelItems(state.sortModel)
    sortedRowsState.value = null
    if (props.rowModelType === 'server') {
      refreshServerData()
    }
  }
  if (state.filterModel) {
    columnFilterDebounceTimers.forEach((timer) => clearTimeout(timer))
    columnFilterDebounceTimers.clear()
    sideBarConditionDebounceTimers.forEach((timer) => clearTimeout(timer))
    sideBarConditionDebounceTimers.clear()
    columnFilterInputMap.value = {}
    sideBarConditionFilterStateMap.value = {}
    headerRowConditionFilterStateMap.value = {}
    filterModel.value = cloneFilterModelItems(state.filterModel)
    sortedRowsState.value = null
    if (props.rowModelType === 'server') {
      refreshServerData()
    }
  }
  if (Object.prototype.hasOwnProperty.call(state, 'advancedFilterModel')) {
    setAdvancedFilterModelInternal(state.advancedFilterModel || null)
  }
  if (typeof state.quickFilterText === 'string') {
    quickFilterText.value = state.quickFilterText
    quickFilterAppliedText.value = state.quickFilterText
    if (quickFilterDebounceTimer) {
      clearTimeout(quickFilterDebounceTimer)
      quickFilterDebounceTimer = null
    }
    sortedRowsState.value = null
    if (props.rowModelType === 'server') {
      refreshServerData()
    }
  }
  if (state.rowGroupFields || state.pivotFields) {
    applyInternalClientStructureState({
      rowGroupFields: state.rowGroupFields,
      pivotFields: state.pivotFields
    })
  }
  if (state.collapsedGroupKeys) {
    collapsedGroupKeys.value = new Set(state.collapsedGroupKeys)
  }
  if (state.expandedTreeRowIds) {
    expandedTreeRowIds.value = new Set(state.expandedTreeRowIds)
  }
  if (state.expandedDetailRowIds) {
    expandedDetailRowIds.value = new Set(state.expandedDetailRowIds)
  }
  if (state.sideBar) {
    const panel = state.sideBar.activePanel
    if (panel && canOpenSidePanel(panel)) {
      activeSidePanel.value = panel
      sideBarVisible.value = !!state.sideBar.visible
    } else {
      sideBarVisible.value = false
    }
  }
  if (typeof state.batchEditActive === 'boolean') {
    if (state.batchEditActive) {
      startBatchEdit()
    } else {
      rollbackBatchEdit()
    }
  }
  if (state.selection?.selectedRowIds) {
    selectedRowIdSet.value = new Set(state.selection.selectedRowIds)
  }

  scheduleClampBodyScrollPosition()
}

const setRows = (rows: any[]) => {
  if (props.rowModelType === 'server') {
    bumpServerRequestVersion()
    serverEditedCellMap.value = new Map()
    applyInternalClientStructureState({
      rowGroupFields: [],
      pivotFields: []
    })
    collapsedGroupKeys.value = new Set()
    expandedDetailRowIds.value = new Set()
    renderedDetailRowIds.value = new Set()
    currentPage.value = 1
    replaceLoadedServerRows(evaluateRows(cloneGridRows(rows)))
    emitCurrentRowsUpdate()
    return
  }

  localRows.value = evaluateRows(cloneGridRows(rows))
  sortedRowsState.value = null
  initializeTreeExpansion(localRows.value)
  expandedDetailRowIds.value = new Set()
  renderedDetailRowIds.value = new Set()
  syncPivotFieldsFromProps(props.pivotFields, { force: true })
  currentPage.value = 1
  emitClientRowsUpdate()
}

const getRows = () => {
  if (props.rowModelType === 'server') {
    return getLoadedServerRows()
  }
  return [...localRows.value]
}

const refreshCells = () => {
  if (props.rowModelType === 'server') {
    return
  }
  localRows.value = evaluateRows(cloneGridRows(localRows.value))
  sortedRowsState.value = null
  emitClientRowsUpdate()
}

const removeRow = (rowId: string | number) => {
  if (props.rowModelType === 'server') {
    const cachedRow = findServerCachedRowById(rowId)?.row

    if (selectedRowIdSet.value.has(rowId)) {
      const nextSelected = new Set(selectedRowIdSet.value)
      nextSelected.delete(rowId)
      selectedRowIdSet.value = nextSelected
      emitSelectionChange()
    }

    deleteServerEditedRowValues(rowId)

    const removeLoadedRow = () => {
      if (!areAllServerRowsLoaded()) {
        return false
      }

      const loadedRows = getLoadedServerRows()
      const nextRows = loadedRows.filter((row, index) => resolveRowId(row, index) !== rowId)
      if (nextRows.length === loadedRows.length) {
        return false
      }

      replaceLoadedServerRows(nextRows)
      emitCurrentRowsUpdate()
      return true
    }

    removeLoadedRow()

    if (props.serverDatasource?.removeRow) {
      queueServerRefreshAfterMutation(props.serverDatasource.removeRow({
        rowId,
        row: cachedRow
      }))
    }
    return
  }

  const nextRows = localRows.value.filter((row, rowIndex) => resolveRowId(row, rowIndex) !== rowId)
  localRows.value = nextRows
  sortedRowsState.value = null

  emitClientRowsUpdate()
}

const addRow = (data: any, index?: number) => {
  if (props.rowModelType === 'server') {
    let insertedLocally = false

    if (areAllServerRowsLoaded()) {
      const nextRows = [...getLoadedServerRows()]
      const rawNextRow = data && typeof data === 'object' ? { ...data } : data
      const nextRow = evaluateSingleRow(rawNextRow)
      if (typeof index === 'number' && index >= 0 && index <= nextRows.length) {
        nextRows.splice(index, 0, nextRow)
      } else {
        nextRows.push(nextRow)
      }
      replaceLoadedServerRows(nextRows)
      emitCurrentRowsUpdate()
      insertedLocally = true
    }

    if (props.serverDatasource?.addRow) {
      queueServerRefreshAfterMutation(props.serverDatasource.addRow({
        data,
        index
      }))
    }

    if (!insertedLocally && !props.serverDatasource?.addRow) {
      return
    }
    return
  }

  const nextRows = [...localRows.value]
  const nextRow = evaluateSingleRow(data)
  if (typeof index === 'number' && index >= 0 && index <= nextRows.length) {
    nextRows.splice(index, 0, nextRow)
  } else {
    nextRows.push(nextRow)
  }
  localRows.value = nextRows
  sortedRowsState.value = null

  emitClientRowsUpdate()
}

const applyTransaction = (transaction: GridRowDataTransaction): GridRowTransactionResult => {
  if (props.rowModelType === 'server') {
    if (!areAllServerRowsLoaded()) {
      return { add: [], update: [], remove: [] }
    }
    const plan = applyRowTransactionToRows(getLoadedServerRows(), transaction, resolveRowId)
    if (!plan.applied) {
      return { add: [], update: [], remove: [] }
    }
    const evaluatedPlan = evaluateTransactionPlanRows(plan.rows, plan.add, plan.update)
    replaceLoadedServerRows(evaluatedPlan.rows)
    emitCurrentRowsUpdate()
    return { add: evaluatedPlan.add, update: evaluatedPlan.update, remove: plan.remove }
  }

  const plan = applyRowTransactionToRows(localRows.value, transaction, resolveRowId)
  if (!plan.applied) {
    return { add: [], update: [], remove: [] }
  }

  const evaluatedPlan = evaluateTransactionPlanRows(plan.rows, plan.add, plan.update)
  localRows.value = evaluatedPlan.rows
  sortedRowsState.value = null
  emitClientRowsUpdate()
  const txResult: GridRowTransactionResult = {
    add: evaluatedPlan.add,
    update: evaluatedPlan.update,
    remove: plan.remove
  }
  flashCellsForTransactionResult(txResult)
  return txResult
}

const {
  applyTransactionAsync,
  flushAsyncTransactions,
  flashCells,
  flashCellsForTransactionResult,
  isCellFlashing
} = useGridAsyncTransactions({
  applyTransaction,
  resolveRowId,
  getVisibleColumns: () => visibleColumns.value,
  getRenderedRows: () => renderRows.value,
  getAsyncWaitMillis: () => props.asyncTransactionWaitMillis,
  isCellChangeFlashEnabled: () => !!props.enableCellChangeFlash
})

const {
  isCellSpanHidden,
  getCellColSpan,
  getCellRowSpan
} = useGridCellSpans({
  renderRows,
  virtualRenderColumns,
  isSpannableRow: (row) => !isSyntheticRowData(row) && !isLoadingRowData(row) && !isDetailRowData(row)
})

const rovingTabCellKey = computed(() => {
  const rows = renderRows.value
  const cols = renderColumns.value
  if (rows.length === 0 || cols.length === 0) {
    return ''
  }
  const current = activeCell.value
  if (current) {
    const hasRow = rows.some(item => item.rowId === current.rowId && !isDetailRowData(item.row))
    const hasCol = cols.some(col => col.field === current.field)
    if (hasRow && hasCol) {
      return `${String(current.rowId)}::${current.field}`
    }
  }
  const fallbackRow =
    rows.find(item => !isDetailRowData(item.row) && !isSyntheticRowData(item.row) && !isLoadingRowData(item.row))
    || rows.find(item => !isDetailRowData(item.row))
  const fallbackCol = cols.find(col => !isStructuralColumn(col)) || cols[0]
  if (!fallbackRow || !fallbackCol) {
    return ''
  }
  return `${String(fallbackRow.rowId)}::${fallbackCol.field}`
})

const getGridCellTabIndex = (rowId: string | number, field: string): number => {
  return `${String(rowId)}::${field}` === rovingTabCellKey.value ? 0 : -1
}

const focusGridCellElement = (rowId: string | number, field: string) => {
  void nextTick(() => {
    const root = gridRootRef.value
    if (!root) {
      return
    }
    const rowIdText = String(rowId)
    const cells = root.querySelectorAll<HTMLElement>('td[role="gridcell"][data-row-id][data-field]')
    for (let i = 0; i < cells.length; i += 1) {
      const cell = cells[i]
      if (cell.getAttribute('data-row-id') === rowIdText && cell.getAttribute('data-field') === field) {
        if (document.activeElement !== cell) {
          cell.focus({ preventScroll: true })
        }
        return
      }
    }
  })
}

const handleGridCellFocus = (
  row: any,
  rowId: string | number,
  column: ColumnDef,
  event: FocusEvent
) => {
  if (event.target !== event.currentTarget) {
    return
  }
  isGridInteractionActive.value = true
  if (isStructuralColumn(column) || isSyntheticRowData(row) || isLoadingRowData(row)) {
    return
  }
  if (!activeCell.value || activeCell.value.rowId !== rowId || activeCell.value.field !== column.field) {
    activeCell.value = { rowId, field: column.field }
  }
}

const { handleGlobalKeydown } = useGridKeyboardNavigation({
  getRowModelType: () => props.rowModelType,
  gridRootRef,
  findInputRef,
  bodyClientHeightRef,
  virtualRowHeight,
  virtualRowCount,
  pagedRows,
  renderRows,
  renderColumns,
  isStructuralColumn,
  resolveRowId,
  resolveRangeRowByIndex,
  activeCell,
  editingCell,
  cellRangeSelections,
  isGridInteractionActive,
  hasOpenTransientMenu: () =>
    headerMenu.value.visible || headerActionMenu.value.visible || contextMenu.value.visible,
  closeTransientMenus,
  cancelCellEdit,
  startCellEdit,
  isEditorInteractionTarget,
  getActiveCellRangeSelections,
  getSelectedRangeMatrices,
  resolveSingleCellSelectionContext,
  copyCurrentSelection,
  clearCopiedCells,
  readClipboardText,
  pasteTextToRange,
  fillSelectedRangeFromActiveCell,
  undoLastEdit,
  redoLastEdit,
  findNext,
  findPrev,
  scrollCellIntoView,
  focusCell: focusGridCellElement,
  emitRangeSelectionChange: () => emit('rangeSelectionChange')
})

const setRowGroupFields = (fields: string[]) => {
  setInternalRowGroupFields(fields)
}

const setPivotFields = (fields: string[]) => {
  setInternalPivotFields(fields)
}

const setColumnOrder = (orderedFields: string[]) => {
  localColumns.value = reorderColumnsByFields(localColumns.value, orderedFields)
  emitColumnLayout()
}

const setSelectedRows = (rows: any[]) => {
  serverSelectAllActive.value = false
  serverDeselectedRowIdSet.value = new Set()
  const ids = rows.map((row, index) => resolveRowId(row, index))
  selectedRowIdSet.value = new Set(ids)
  emitSelectionChange()
}

const setSortModel = (model: SortModelItem[]) => {
  sortModel.value = cloneSortModelItems(model)
  sortedRowsState.value = null
  currentPage.value = 1
  if (props.rowModelType === 'server') {
    refreshServerData()
  }
  emit('sortChange', cloneSortModelItems(sortModel.value))
}

const setFilterModel = (model: FilterModelItem[]) => {
  columnFilterDebounceTimers.forEach((timer) => clearTimeout(timer))
  columnFilterDebounceTimers.clear()
  sideBarConditionDebounceTimers.forEach((timer) => clearTimeout(timer))
  sideBarConditionDebounceTimers.clear()
  columnFilterInputMap.value = {}
  sideBarConditionFilterStateMap.value = {}
  headerRowConditionFilterStateMap.value = {}
  filterModel.value = cloneFilterModelItems(model)
  sortedRowsState.value = null
  currentPage.value = 1
  if (props.rowModelType === 'server') {
    refreshServerData()
  }
  emit('filterChange', cloneFilterModelItems(filterModel.value))
}

const setAdvancedFilterModel = (model: GridAdvancedFilterModel) => {
  setAdvancedFilterModelInternal(model)
}

const getAdvancedFilterModel = () => {
  return cloneAdvancedFilterModel(advancedFilterModel.value)
}

const setQuickFilter = (text: string) => {
  quickFilterText.value = text
  quickFilterAppliedText.value = text
  sortedRowsState.value = null
  if (quickFilterDebounceTimer) {
    clearTimeout(quickFilterDebounceTimer)
    quickFilterDebounceTimer = null
  }
  currentPage.value = 1
  if (props.rowModelType === 'server') {
    refreshServerData()
  }
}

const getSelectedRowCountApi = () => {
  return getSelectedRowCount()
}

const gridApi: GridApi = {
  setRows,
  getRows,
  getSelectedRowCount: getSelectedRowCountApi,
  updateRow,
  removeRow,
  addRow,
  applyTransaction,
  applyTransactionAsync,
  flushAsyncTransactions,
  flashCells,
  getCellRanges,
  addCellRange,
  clearRangeSelection,
  refreshServerData,
  getSelectedRows,
  setSelectedRows,
  setSortModel,
  setFilterModel,
  setAdvancedFilterModel,
  getAdvancedFilterModel,
  undoLastEdit,
  redoLastEdit,
  startBatchEdit,
  commitBatchEdit,
  rollbackBatchEdit,
  refreshCells,
  setQuickFilter,
  setRowGroupFields,
  setPivotFields,
  setColumnOrder,
  setColumnWidth,
  exportCsv: exportCsvInternal,
  exportExcel: exportExcelInternal,
  getState,
  applyState,
  find: findInGrid,
  getSelectedRangeData,
  getPivotChartData,
  expandTreeRow,
  collapseTreeRow,
  toggleTreeRow,
  expandDetailRow,
  collapseDetailRow,
  toggleDetailRow
}

defineExpose<GridApi>(gridApi)
</script>

<style scoped src="./Grid.css"></style>

/**
 * Namespace Api
 *
 * All backend api type
 */
declare namespace Api {
  namespace Common {
    /** common params of paginating */
    interface PaginatingCommonParams {
      /** current page number */
      current: number;
      /** page size */
      size: number;
      /** total count */
      total: number;
    }

    /** common params of paginating query list data */
    interface PaginatingQueryRecord<T = any> extends PaginatingCommonParams {
      records: T[];
    }

    /** common search params of table */
    type CommonSearchParams = Pick<Common.PaginatingCommonParams, 'current' | 'size'>;

    /**
     * enable status
     *
     * - "1": enabled
     * - "2": disabled
     */
    type EnableStatus = '1' | '2';

    /** common record */
    type CommonRecord<T = any> = {
      /** record id */
      id: number;
      /** record creator */
      createBy: string;
      /** record create time */
      createTime: string;
      /** record updater */
      updateBy: string;
      /** record update time */
      updateTime: string;
      /** record status */
      status: EnableStatus | null;
    } & T;

    /** listConf interface response data */
    interface ListConfData {
      /** tabs data */
      Tabs: ListConfTab[];
      /** configuration */
      Conf: ListConfConf;
      /** filters data */
      Filters: any[];
      /** right filters data */
      FilterRight: any[];
      /** tools data */
      Tools: ListConfTool[];
      /** context menu items */
      MenuItems: any[] | Record<string, any[]>;
      /** columns data */
      Columns: ListConfColumn[];
    }

    /** listConf tab */
    interface ListConfTab {
      /** tab name */
      Name: string;
      /** tab index */
      Index: string;
      /** tab icon */
      Icon: string;
    }

    /** listConf tool */
    interface ListConfTool {
      /** dict */
      Dict: string;
      /** name */
      Name: string;
      /** field */
      Field: string;
      /** show index */
      ShowIndex: string;
      /** show name */
      ShowName: string;
      /** type */
      Type: string;
      /** width */
      Width: string;
      /** action */
      Action: string;
      Flex: number;
      /** context */
      context: {
        data?: any;
      };
    }

    /** listConf column */
    interface ListConfColumn {
      /** header name */
      headerName: string;
      /** field */
      field: string;
      /** type */
      type: string;
      /** editable */
      editable: boolean;
      /** cell editor popup */
      cellEditorPopup: boolean;
      /** single click edit */
      singleClickEdit: boolean;
      /** sortable */
      sortable: boolean;
      /** filter */
      filter: string;
      /** width */
      width?: number;
      /** flex */
      flex?: number;
      /** context */
      context: {
        data?: ListConfTool[];
      };
    }

    /** listConf configuration */
    interface ListConfConf {
      /** show pages */
      showPages: boolean;
      /** tree data */
      TreeData: boolean;
      /** page sizes */
      pageSizes: string;
      /** suppress context menu */
      suppressContextMenu: boolean;
      /** prevent default on context menu */
      preventDefaultOnContextMenu: boolean;
      /** allow context menu with control key */
      allowContextMenuWithControlKey: boolean;
      /** suppress menu hide */
      suppressMenuHide: boolean;
    }

    /** listConf interface response */
    interface Response<T = any> {
      /** response code */
      resp_code: string;
      /** status */
      status: number;
      /** message */
      msg: string;
      /** url */
      url: string;
      /** dynamic token */
      dynamicToken: string;
      /** timestamp */
      t: string;
      /** response data */
      data: T;
    }
  }
}

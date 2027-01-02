declare namespace Api {
  namespace Route {
    type ZanRouteNode = import('@/router/routes/zan-routes').ZanRouteNode;

    interface MenuRoute extends ZanRouteNode {
      id: string;
    }

    interface UserRoute {
      routes: MenuRoute[];
      home: import('@/router/routes/zan-routes').ZanRouteKey;
    }
  }
}

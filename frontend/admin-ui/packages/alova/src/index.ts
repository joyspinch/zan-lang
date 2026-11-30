import { createAlova } from 'alova';
import type { AlovaDefaultCacheAdapter, AlovaGenerics, AlovaGlobalCacheAdapter } from 'alova';
import VueHook from 'alova/vue';
import adapterFetch from 'alova/fetch';
import type { FetchRequestInit } from 'alova/fetch';
import { BACKEND_ERROR_CODE } from './constant';
import type { CustomAlovaConfig, RequestOptions } from './type';

export const createAlovaRequest = <
  RequestConfig = FetchRequestInit,
  ResponseType = Response,
  ResponseHeader = Headers,
  L1Cache extends AlovaGlobalCacheAdapter = AlovaDefaultCacheAdapter,
  L2Cache extends AlovaGlobalCacheAdapter = AlovaDefaultCacheAdapter
>(
  customConfig: CustomAlovaConfig<
    AlovaGenerics<any, any, RequestConfig, ResponseType, ResponseHeader, L1Cache, L2Cache, any>
  >,
  options: RequestOptions<AlovaGenerics<any, any, RequestConfig, ResponseType, ResponseHeader, L1Cache, L2Cache, any>>
) => {
  const instance = createAlova({
    ...customConfig,
    timeout: customConfig.timeout ?? 10 * 1000,
    requestAdapter: (customConfig.requestAdapter as any) ?? adapterFetch(),
    statesHook: VueHook,
    beforeRequest: options.onRequest as any,
    responded: {
      onSuccess: async (response, method) => {
        // check if http status is success
        let error: any = null;
        let transformedData: any = null;
        try {
          if (await options.isBackendSuccess(response)) {
            transformedData = await options.transformBackendResponse(response);
          } else {
            error = new Error('the backend request error');
            error.code = BACKEND_ERROR_CODE;
          }
        } catch (err) {
          error = err;
        }

        if (error) {
          await options.onError?.(error, response, method);
          throw error;
        }

        return transformedData;
      },
      onComplete: options.onComplete,
      onError: (error, method) => options.onError?.(error, null, method)
    }
  });

  return instance;
};

export { BACKEND_ERROR_CODE };
export type * from './type';
export type * from 'alova';

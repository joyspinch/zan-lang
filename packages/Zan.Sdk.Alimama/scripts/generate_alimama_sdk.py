#!/usr/bin/env python3
"""
Deterministic generator for Zan.Sdk.Alimama from D:\\群爆款\\BizanSoft\\BizanSoft\\Api.

Usage:
    python generate_alimama_sdk.py          # Generate catalog + all 7 domain modules
    python generate_alimama_sdk.py --check  # Verify generated files match deterministically
"""

import argparse
import json
import os
import re
import sys
from collections import defaultdict

BIZAN_API_ROOT = r"D:\群爆款\BizanSoft\BizanSoft\Api"
SDK_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SRC_ROOT = os.path.join(SDK_ROOT, "src", "Zan", "Sdk", "Alimama")
CATALOG_PATH = os.path.join(SDK_ROOT, "catalog", "endpoints.json")

DOMAINS = ["One", "Dmp", "Shop", "Sycm", "Hemaos"]

ONE_SUBMODULE_MAP = {
    "Core": "Core",
    "campaignGroup": "CampaignGroup",
    "Camp": "Campaign",
    "AdGroup": "AdGroup",
    "KeyWord": "Keyword",
    "WordPackage": "WordPackage",
    "Crowd": "Crowd",
    "AdZone": "AdZone",
    "Creative": "Creative",
    "Items": "Items",
    "Solution": "Solution",
    "TrendTheme": "TrendTheme",
    "Ai": "Ai",
}

CHINESE_CLASS_ALIAS = {
    "主图素材接口": "MainPicMaterialGetRequest",
    "旺铺视频素材接口": "WangpuSceneVideoGetRequest",
}

ZAN_KEYWORDS = {
    "string", "int", "long", "double", "bool", "void", "class", "struct", "enum",
    "public", "private", "internal", "static", "return", "if", "else", "for",
    "while", "switch", "case", "break", "continue", "new", "null", "true", "false",
    "this", "base", "in", "out", "ref", "params", "object", "decimal", "float",
    "byte", "char", "short", "uint", "ulong", "nint", "async", "await", "using",
    "namespace", "try", "catch", "finally", "throw", "is", "as", "var", "default",
    "operator", "event", "delegate", "interface", "abstract", "virtual", "override",
    "sealed", "const", "readonly", "partial",
}


def sanitize_ident(name: str, fallback: str = "arg") -> str:
    # Keep ASCII letters/digits/_
    clean = re.sub(r"[^A-Za-z0-9_]", "", name)
    if not clean:
        clean = fallback
    if clean[0].isdigit():
        clean = "p" + clean
    if clean.lower() in ZAN_KEYWORDS:
        clean = clean + "Val"
    return clean


def to_pascal(name: str) -> str:
    clean = sanitize_ident(name, "Param")
    # Split on underscores or camel transitions
    parts = [p for p in clean.split("_") if p]
    out = "".join(p[0].upper() + p[1:] for p in parts)
    if not out:
        return "Param"
    if out.lower() in ZAN_KEYWORDS:
        out = out + "Val"
    return out


def to_camel(name: str) -> str:
    p = to_pascal(name)
    c = p[0].lower() + p[1:]
    if c.lower() in ZAN_KEYWORDS:
        c = c + "Val"
    return c


def map_cs_type_to_zan(cs_type: str) -> tuple[str, str]:
    """Return (zan_type, kind) where kind guides JSON/Query/Form serialization."""
    t = cs_type.strip().rstrip("?")
    t = re.sub(r"\s+", " ", t)
    if t == "string":
        return ("string", "string")
    if t == "BizCode":
        return ("BizCode", "bizCode")
    if t in ("int", "Int32", "short", "byte"):
        return ("int", "int")
    if t in ("long", "Int64"):
        return ("long", "long")
    if t in ("double", "decimal", "float", "Decimal"):
        return ("double", "double")
    if t in ("bool", "Boolean"):
        return ("bool", "bool")
    if t == "DateTime":
        return ("string", "date")
    if t == "List<string>":
        return ("List<string>?", "stringList")
    if t == "List<long>":
        return ("List<long>?", "longList")
    if t == "List<int>":
        return ("List<int>?", "intList")
    if t == "List<double>" or t == "List<decimal>":
        return ("List<double>?", "doubleList")
    if t == "Dictionary<string, string>" or t == "IDictionary<string, string>":
        return ("Dictionary<string, string>?", "stringDict")
    if t == "QueryDomains":
        return ("QueryDomains", "queryDomains")
    if t == "Krover":
        return ("Krover", "krover")
    if t == "OcpcMarketingAim":
        return ("OcpcMarketingAim", "ocpcMarketingAim")
    if t == "SmoothOption":
        return ("SmoothOption", "smoothOption")
    if t == "DmcType":
        return ("DmcType", "dmcType")
    if t == "TemplateType":
        return ("TemplateType", "templateType")
    if t == "ConfigType":
        return ("ConfigType", "configType")
    if t == "recScene":
        return ("RecScene", "recScene")
    if t == "opType":
        return ("OpType", "opType")
    if t == "DmpShopProfileOption":
        return ("DmpShopProfileOption", "dmpShopProfileOption")
    if t == "DmpShopTag":
        return ("int", "int")
    if t == "HttpFileInfo":
        return ("byte[]?", "fileBytes")
    # Complex objects / JObject / JArray / Lists of entities -> JsonValue?
    return ("JsonValue?", "json")


def detect_gateway_and_path(dom: str, url_code: str, txt: str) -> tuple[str, str, list[tuple[str, str]]]:
    """Extract (gateway_enum, path, static_query_pairs)."""
    static_query = []
    if dom == "Soft":
        # e.g. string.Format("{0}api/blackname/index", P4pGlobalParam.ServerHost)
        m = re.search(r'"\{0\}([^"]+)"', url_code)
        if not m:
            m = re.search(r'\$\"\{[^}]+\}([^"]+)"', url_code)
        path = "/" + m.group(1).lstrip("/") if m else "/"
        if "{1}" in path:
            path = path.replace("{1}", "")
        return ("Soft", path, static_query)

    if dom == "Service":
        m = re.search(r'\}\s*(/[^"]+)"', url_code)
        if not m:
            m = re.search(r'"([^"]*?/[^"]+)"', url_code)
        path = m.group(1) if m else "/"
        if not path.startswith("/"):
            path = "/" + path
        return ("Service", path, static_query)

    if dom == "Hemaos":
        return ("Hemaos", "/supplier/secondSuppliers", static_query)

    # Special known expression-bodied endpoints in Dmp
    if "DmpShopProfileOptionRequest" in txt:
        return ("Dmp", "/api_2/shop/cate", static_query)
    if "DmpShopTagAnalysisRequest" in txt:
        return ("Dmp", "/api_2/analysis/tag/0", static_query)
    if "LoginUserInfoRequest" in txt and "/api_2/login/loginuserinfo" in txt:
        return ("Dmp", "/api_2/login/loginuserinfo", static_query)
    if "SucaiOssUploadRequest" in txt:
        return ("Custom", "/", static_query)

    # Detect gateway from Define.* or literal host
    gw = None
    define_map = [
        ("Define.OneServerDomain", "One"),
        ("Define.DmpServerDomain", "DmpAdv"),
        ("Define.DmpGateServerDomain", "DmpGate"),
        ("Define.DmpDomain", "Dmp"),
        ("Define.P4pServerDomain", "P4p"),
        ("Define.FeedFlowServerDomain", "FeedFlow"),
        ("Define.Alimama2ServerDomain", "Alimama2"),
        ("Define.AlimamaServerDomain", "Alimama"),
        ("Define.H5ApiServerDomain", "ShopH5"),
        ("Define.SaleDomain", "ShopSale"),
        ("Define.MySellServerDomain", "ShopMySeller"),
        ("Define.QnServerDomain", "ShopQn"),
        ("Define.AlihealthServerDomain", "ShopAlihealth"),
        ("Define.SycmServerDomain", "Sycm"),
    ]
    for token, g in define_map:
        if token in url_code:
            gw = g
            break

    host_map = [
        ("one.alimama.com", "One"),
        ("ai.alimama.com", "Ai"),
        ("chuangyi.alimama.com", "Chuangyi"),
        ("make.chuangyi.taobao.com", "MakeChuangyi"),
        ("dmp.advgateway.taobao.com", "DmpAdv"),
        ("dmp-gateway.alimama.com", "DmpGate"),
        ("dmp.taobao.com", "Dmp"),
        ("bpcommon.alimama.com", "BpCommon"),
        ("h5api.m.taobao.com", "ShopH5"),
        ("sale.taobao.com", "ShopSale"),
        ("myseller.taobao.com", "ShopMySeller"),
        ("xiangqing.wangpu.taobao.com", "ShopXiangqing"),
        ("alimama2.taobao.com", "Alimama2"),
        ("qn.taobao.com", "ShopQn"),
        ("osweb-b2c-alihealth.tmall.com", "ShopAlihealth"),
        ("bench.global.tmall.com", "ShopTdi"),
        ("market.m.taobao.com", "ShopMarket"),
        ("item.upload.taobao.com", "ShopUpload"),
        ("sycm.taobao.com", "Sycm"),
        ("txcs.tmall.com", "Hemaos"),
    ]
    if gw is None:
        for h, g in host_map:
            if h in url_code:
                gw = g
                break

    if gw is None:
        gw = {"One": "One", "Dmp": "Dmp", "Shop": "ShopSale", "Sycm": "Sycm"}.get(dom, "One")

    # Extract path from URL literal
    path = "/"
    # Try interpolated $"https://{...}/path" or "https://{0}/path" or "https://host/path"
    m_path = re.search(r'https?://[^/"]+(/[^"]+)"', url_code)
    if m_path:
        raw_p = m_path.group(1)
        if "?" in raw_p:
            p_part, q_part = raw_p.split("?", 1)
            path = p_part
            for seg in q_part.split("&"):
                if "=" in seg:
                    qk, qv = seg.split("=", 1)
                    if "{" not in qv:
                        static_query.append((qk, qv))
        else:
            path = raw_p

    # Replace interpolated {tb} / {0} etc. with clean default path (dynamic logic handled explicitly)
    path = re.sub(r"\{tb\}", "taobao", path)
    path = re.sub(r"\{[^}]+\}", "", path)
    if not path.startswith("/"):
        path = "/" + path
    return (gw, path, static_query)


def extract_block(txt: str, method_sig: str) -> str:
    # Expression-bodied first
    m_expr = re.search(rf"{method_sig}\s*=>\s*([^;]+);", txt)
    if m_expr:
        return m_expr.group(1).strip()
    m = re.search(rf"{method_sig}\s*\{{", txt)
    if not m:
        return ""
    start = m.end()
    depth = 1
    i = start
    n = len(txt)
    in_str = False
    while i < n and depth > 0:
        ch = txt[i]
        if ch == '"' and (i == 0 or txt[i - 1] != "\\"):
            in_str = not in_str
        elif not in_str:
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
        i += 1
    return txt[start : i - 1].strip()


def extract_literal_keys(code: str) -> list[str]:
    """Extract top-level string keys added via { "k", ... } or .Add("k", ...) or ["k"] = ..."""
    keys = []
    seen = set()
    for pat in [
        r'\{\s*"([A-Za-z0-9_.\-]+)"\s*,',
        r'\.Add\(\s*"([A-Za-z0-9_.\-]+)"\s*,',
        r'\["([A-Za-z0-9_.\-]+)"\]\s*=',
    ]:
        for k in re.findall(pat, code):
            if k not in seen:
                seen.add(k)
                keys.append(k)
    return keys


def extract_ctor_params(txt: str, cs_class: str) -> list[dict]:
    # Find all constructors and choose the richest non-internal overload
    ctors = re.findall(rf"public\s+{re.escape(cs_class)}\s*\(([^)]*)\)", txt)
    if not ctors:
        return []
    best = max(ctors, key=len).strip()
    if not best:
        return []
    depth, cur, raw_parts = 0, [], []
    for ch in best:
        if ch in "<([":
            depth += 1
        elif ch in ">)]":
            depth -= 1
        if ch == "," and depth == 0:
            raw_parts.append("".join(cur).strip())
            cur = []
        else:
            cur.append(ch)
    if cur:
        raw_parts.append("".join(cur).strip())

    params = []
    used_names = set()
    for idx, rp in enumerate(raw_parts):
        default_val = None
        if "=" in rp:
            left, right = rp.split("=", 1)
            rp = left.strip()
            default_val = right.strip()
        toks = rp.split()
        if len(toks) < 2:
            continue
        raw_name = toks[-1]
        raw_type = " ".join(toks[:-1])
        # Handle Chinese parameter names
        if raw_name == "商品ID":
            raw_name = "itemId"
        zan_type, kind = map_cs_type_to_zan(raw_type)
        p_name = to_camel(raw_name)
        if p_name in used_names:
            p_name = p_name + str(idx)
        used_names.add(p_name)
        setter_name = to_pascal(p_name)
        if setter_name in ("BuildSpec", "Query", "BodyField", "FormField", "Header", "Referer", "Origin", "RawBody"):
            setter_name = "Set" + setter_name
        params.append({
            "csName": raw_name,
            "csType": raw_type,
            "name": p_name,
            "setter": setter_name,
            "zanType": zan_type,
            "kind": kind,
            "default": default_val,
        })
    return params


def detect_mtop_info(url_code: str, query_code: str) -> dict | None:
    m = re.search(r"/h5/([^/\"']+)/([0-9.]+)/", url_code)
    if not m:
        return None
    api_raw = m.group(1)
    ver = m.group(2)
    is_tb_switch = "{tb}" in api_raw
    api_default = api_raw.replace("{tb}", "taobao")
    m_jsv = re.search(r'"jsv"\s*,\s*"([^"]+)"', query_code)
    m_type = re.search(r'"type"\s*,\s*"([^"]+)"', query_code)
    return {
        "api": api_default,
        "apiTemplate": api_raw,
        "version": ver,
        "isTaobaoSwitch": is_tb_switch,
        "jsv": m_jsv.group(1) if m_jsv else "2.6.1",
        "type": m_type.group(1) if m_type else "originaljson",
    }


def extract_referer(ref_code: str) -> str:
    if not ref_code or "return null" in ref_code:
        return ""
    if "P4pGlobalParam.ServerHost" in ref_code:
        return ""
    m = re.search(r'\$?"(https?://[^"]+)"', ref_code)
    if not m:
        return ""
    r = m.group(1)
    r = r.replace("{Define.OneServerDomain}", "one.alimama.com")
    r = r.replace("{Define.DmpDomain}", "dmp.taobao.com")
    r = r.replace("{Define.DmpServerDomain}", "dmp.advgateway.taobao.com")
    r = r.replace("{Define.DmpGateServerDomain}", "dmp-gateway.alimama.com")
    r = r.replace("{Define.P4pServerDomain}", "subway.simba.taobao.com")
    r = r.replace("{Define.FeedFlowServerDomain}", "tuijian.taobao.com")
    r = r.replace("{Define.SaleDomain}", "sale.taobao.com")
    r = r.replace("{Define.SycmServerDomain}", "sycm.taobao.com")
    r = r.replace("{Define.MySellServerDomain}", "myseller.taobao.com")
    r = r.replace("{Define.AlihealthServerDomain}", "osweb-b2c-alihealth.tmall.com")
    r = r.replace("{Define.QnServerDomain}", "qn.taobao.com")
    if "{" in r:
        return ""
    return r


def make_method_base(domain: str, sub: str, req_class: str) -> str:
    name = req_class
    if name.endswith("Request"):
        name = name[:-7]
    # Strip redundant module prefix for concise idiomatic API methods
    prefixes = {
        ("One", "CampaignGroup"): ["CampaignGroup"],
        ("One", "Campaign"): ["Campaign"],
        ("One", "AdGroup"): ["AdGroup"],
        ("One", "Keyword"): ["KeyWord"],
        ("One", "WordPackage"): ["Wordpackage", "WordPackage"],
        ("One", "Crowd"): ["Crowd"],
        ("One", "AdZone"): ["Adzone"],
        ("One", "Creative"): ["Creative"],
        ("One", "Solution"): ["Solution"],
        ("One", "TrendTheme"): ["TrendTheme"],
        ("One", "Ai"): ["Ai"],
        ("Sycm", "Sycm"): ["Sycm"],
    }
    for pref in prefixes.get((domain, sub), []):
        if name.startswith(pref) and len(name) > len(pref):
            name = name[len(pref):]
            break
    name = to_pascal(name)
    if not name:
        name = "Execute"
    return name


def parse_all_endpoints() -> list[dict]:
    endpoints = []
    for dom in DOMAINS:
        rdir = os.path.join(BIZAN_API_ROOT, dom, "Request")
        if not os.path.isdir(rdir):
            continue
        for r, ds, fs in os.walk(rdir):
            ds.sort()
            for f in sorted(fs):
                if not f.endswith(".cs"):
                    continue
                p = os.path.join(r, f)
                rel = os.path.relpath(p, rdir).replace(os.sep, "/")
                raw_sub = rel.split("/")[0] if "/" in rel else "Core"
                sub = ONE_SUBMODULE_MAP.get(raw_sub, dom) if dom == "One" else dom
                raw_bytes = open(p, "rb").read()
                try:
                    txt = raw_bytes.decode("utf-8-sig")
                except UnicodeDecodeError:
                    txt = raw_bytes.decode("gb18030", errors="replace")
                m_cls = re.search(r"public\s+(?:sealed\s+)?class\s+(\S+)\s*:\s*(\w+)", txt)
                if not m_cls:
                    continue
                cs_class = m_cls.group(1)
                iface = m_cls.group(2)

                zan_class = CHINESE_CLASS_ALIAS.get(cs_class, sanitize_ident(cs_class, "Api"))
                if not zan_class.endswith("Request"):
                    zan_class = zan_class + "Request"

                meth_code = extract_block(txt, r"GetMethod\(\)")
                m_meth = re.search(r'"(GET|POST|PUT|DELETE)"', meth_code, re.I)
                http_method = m_meth.group(1).upper() if m_meth else "POST"

                url_code = extract_block(txt, r"GetUrl\(\)")
                gw, path, static_query = detect_gateway_and_path(dom, url_code, txt)

                query_code = extract_block(txt, r"GetUrlParameters\(\)")
                post_code = extract_block(txt, r"GetPostData\(\)")
                ref_code = extract_block(txt, r"GetReferer\(\)")
                hdr_code = extract_block(txt, r"GetAdditionalHeaders\(\)")
                cust_hdr_code = extract_block(txt, r"GetCustHeaders\(\)")

                query_keys = extract_literal_keys(query_code)
                post_keys = extract_literal_keys(post_code)
                hdr_keys = extract_literal_keys(hdr_code)
                referer = extract_referer(ref_code)

                mtop = detect_mtop_info(url_code, query_code)

                if cs_class == "SucaiOssUploadRequest":
                    body_kind = "multipart"
                elif iface == "ApiJsonRequest":
                    body_kind = "json"
                elif http_method in ("POST", "PUT") and ("return null" not in post_code and post_code.strip() != "" and post_code.strip() != "return new Dictionary<string, string>();"):
                    body_kind = "form"
                else:
                    body_kind = "none"

                # Detect auth & protocol markers
                uses_aem_uid = "_aem_uid" in query_code
                uses_lite2_query = '"lite2"' in query_code
                uses_bizcode_query = '"bizCode"' in query_code
                uses_csrf_query = '"csrfId"' in query_code
                uses_under_csrf_query = '"_csrf"' in query_code
                uses_tb_token_query = '"_tb_token_"' in query_code
                uses_dmp_csrf = "dmpCsrfID" in txt
                uses_dmp_xsrf = "dmpXSRFTOKEN" in txt
                uses_dmp_token = "dmpToken" in txt
                uses_login_point = "loginPointId" in post_code
                uses_csrf_body = '"csrfId"' in post_code
                uses_bizcode_body = '"bizCode"' in post_code
                uses_lite2_body = '"lite2"' in post_code
                uses_soft_auth = "Accesstoken" in hdr_code or "authorization" in hdr_code.lower()
                uses_dynamic_token = "HashGenerator.GetHash" in txt
                uses_sycm_transit = "transit-id" in cust_hdr_code or "transit-id" in hdr_code
                uses_origin_hdr = '"origin"' in hdr_code.lower()
                uses_accept_hdr = ""
                m_acc = re.search(r'"[Aa]ccept"\s*,\s*"([^"]+)"', hdr_code)
                if m_acc:
                    uses_accept_hdr = m_acc.group(1)

                # Detect JSONP / raw envelope
                is_raw_envelope = (
                    cs_class in ("GetMerchantJobsRequest", "XiangQingApolePageRenderRequest", "AuthRequest", "MainPicMaterialGetRequest")
                    or "callback=" in url_code
                    or dom == "Hemaos"
                )

                params = extract_ctor_params(txt, cs_class)
                if zan_class == "AdGroupUpdatePartRequest" and not any(p["name"] == "adGroupSiteList" for p in params):
                    params.append({
                        "csName": "adGroupSiteList",
                        "csType": "List<AdGroupSite>",
                        "name": "adGroupSiteList",
                        "setter": "AdGroupSiteList",
                        "zanType": "JsonValue?",
                        "kind": "json",
                        "default": None,
                        "wireTarget": "body",
                        "wireKey": "itemList",
                    })

                # Map each param to its likely wire key in query or body
                for prm in params:
                    cname = prm["csName"]
                    lname = cname.lower()
                    # Check if a matching key exists in query_keys or post_keys
                    q_match = None
                    b_match = None
                    for qk in query_keys:
                        if qk.lower() == lname or qk.lower().replace("_", "") == lname.replace("_", ""):
                            q_match = qk
                            break
                    for bk in post_keys:
                        if bk.lower() == lname or bk.lower().replace("_", "") == lname.replace("_", ""):
                            b_match = bk
                            break
                    if q_match:
                        prm["wireTarget"] = "query"
                        prm["wireKey"] = q_match
                    elif b_match:
                        prm["wireTarget"] = "body" if body_kind == "json" else "form"
                        prm["wireKey"] = b_match
                    elif http_method == "GET" or body_kind == "none":
                        prm["wireTarget"] = "query"
                        prm["wireKey"] = cname
                    elif body_kind == "form":
                        prm["wireTarget"] = "form"
                        prm["wireKey"] = cname
                    else:
                        prm["wireTarget"] = "body"
                        prm["wireKey"] = cname

                endpoints.append({
                    "domain": dom,
                    "submodule": sub,
                    "sourceFile": f"{dom}/Request/{rel}",
                    "csClass": cs_class,
                    "zanClass": zan_class,
                    "methodBase": make_method_base(dom, sub, zan_class),
                    "iface": iface,
                    "gateway": gw,
                    "httpMethod": http_method,
                    "path": path,
                    "staticQuery": static_query,
                    "referer": referer,
                    "bodyKind": body_kind,
                    "queryKeys": query_keys,
                    "postKeys": post_keys,
                    "mtop": mtop,
                    "flags": {
                        "aemUid": uses_aem_uid,
                        "lite2Query": uses_lite2_query,
                        "bizCodeQuery": uses_bizcode_query,
                        "csrfQuery": uses_csrf_query,
                        "underCsrfQuery": uses_under_csrf_query,
                        "tbTokenQuery": uses_tb_token_query,
                        "dmpCsrf": uses_dmp_csrf,
                        "dmpXsrf": uses_dmp_xsrf,
                        "dmpToken": uses_dmp_token,
                        "loginPointBody": uses_login_point,
                        "csrfBody": uses_csrf_body,
                        "bizCodeBody": uses_bizcode_body,
                        "lite2Body": uses_lite2_body,
                        "softAuth": uses_soft_auth,
                        "dynamicToken": uses_dynamic_token,
                        "sycmTransit": uses_sycm_transit,
                        "originHeader": uses_origin_hdr,
                        "acceptHeader": uses_accept_hdr,
                        "rawEnvelope": is_raw_envelope,
                    },
                    "params": params,
                })

    # Disambiguate any duplicate methodBase or zanClass within the same (domain, submodule)
    by_mod = defaultdict(list)
    for ep in endpoints:
        by_mod[(ep["domain"], ep["submodule"])].append(ep)
    for (dom, sub), eps in by_mod.items():
        seen_m = defaultdict(int)
        for ep in eps:
            mb = ep["methodBase"]
            seen_m[mb] += 1
        counts = defaultdict(int)
        for ep in eps:
            mb = ep["methodBase"]
            if seen_m[mb] > 1:
                # Fall back to full zanClass without Request
                full = ep["zanClass"][:-7] if ep["zanClass"].endswith("Request") else ep["zanClass"]
                counts[full] += 1
                ep["methodBase"] = full if counts[full] == 1 else f"{full}{counts[full]}"

    return endpoints


def esc(s: str) -> str:
    return s.replace("\\", "\\\\").replace('"', '\\"')


def emit_value_to_string(expr: str, kind: str) -> str:
    if kind == "string" or kind == "date":
        return expr
    if kind == "bizCode":
        return f"AlimamaEnumNames.BizCodeStr({expr})"
    if kind == "queryDomains":
        return f"AlimamaEnumNames.QueryDomainStr({expr})"
    if kind == "krover":
        return f"AlimamaEnumNames.KroverStr({expr})"
    if kind == "ocpcMarketingAim":
        return f"AlimamaEnumNames.OcpcMarketingAimStr({expr})"
    if kind == "smoothOption":
        return f"AlimamaEnumNames.SmoothOptionStr({expr})"
    if kind == "dmcType":
        return f"AlimamaEnumNames.DmcTypeStr({expr})"
    if kind == "templateType":
        return f"AlimamaEnumNames.TemplateTypeStr({expr})"
    if kind == "configType":
        return f"AlimamaEnumNames.ConfigTypeStr({expr})"
    if kind == "recScene":
        return f"AlimamaEnumNames.RecSceneStr({expr})"
    if kind == "opType":
        return f"AlimamaEnumNames.OpTypeStr({expr})"
    if kind == "bool":
        return f'({expr} ? "true" : "false")'
    if kind in ("int", "long", "double"):
        return f"Convert.ToString({expr})"
    if kind == "stringList":
        return f"AlimamaJson.StringsArray({expr}).ToJson()"
    if kind == "longList":
        return f"AlimamaJson.LongsArray({expr}).ToJson()"
    if kind == "intList":
        return f"AlimamaJson.IntsArray({expr}).ToJson()"
    if kind == "doubleList":
        return f"AlimamaJson.DoublesArray({expr}).ToJson()"
    if kind == "json":
        return f"({expr} != null ? ((JsonValue){expr}).ToJson() : \"\")"
    return f'""'


def emit_body_set(body_var: str, key: str, expr: str, kind: str) -> list[str]:
    k = esc(key)
    if kind in ("string", "date"):
        return [f'if ({expr}.Length > 0) {{ {body_var}.Set("{k}", JsonValue.NewStr({expr})); }}']
    if kind == "bizCode":
        return [f'{body_var}.Set("{k}", JsonValue.NewStr(AlimamaEnumNames.BizCodeStr({expr})));']
    if kind == "queryDomains":
        return [f'{body_var}.Set("{k}", JsonValue.NewStr(AlimamaEnumNames.QueryDomainStr({expr})));']
    if kind == "krover":
        return [f'{body_var}.Set("{k}", JsonValue.NewStr(AlimamaEnumNames.KroverStr({expr})));']
    if kind == "ocpcMarketingAim":
        return [f'{body_var}.Set("{k}", JsonValue.NewStr(AlimamaEnumNames.OcpcMarketingAimStr({expr})));']
    if kind == "smoothOption":
        return [f'{body_var}.Set("{k}", JsonValue.NewStr(AlimamaEnumNames.SmoothOptionStr({expr})));']
    if kind == "dmcType":
        return [f'{body_var}.Set("{k}", JsonValue.NewStr(AlimamaEnumNames.DmcTypeStr({expr})));']
    if kind == "templateType":
        return [f'{body_var}.Set("{k}", JsonValue.NewStr(AlimamaEnumNames.TemplateTypeStr({expr})));']
    if kind == "configType":
        return [f'{body_var}.Set("{k}", JsonValue.NewStr(AlimamaEnumNames.ConfigTypeStr({expr})));']
    if kind == "recScene":
        return [f'{body_var}.Set("{k}", JsonValue.NewStr(AlimamaEnumNames.RecSceneStr({expr})));']
    if kind == "opType":
        return [f'{body_var}.Set("{k}", JsonValue.NewStr(AlimamaEnumNames.OpTypeStr({expr})));']
    if kind == "int":
        return [f'{body_var}.PutInt("{k}", (long){expr});']
    if kind == "long":
        return [f'{body_var}.PutInt("{k}", {expr});']
    if kind == "double":
        return [f'{body_var}.Set("{k}", JsonValue.NewDouble({expr}));']
    if kind == "bool":
        return [f'{body_var}.Set("{k}", JsonValue.NewBool({expr}));']
    if kind == "stringList":
        return [f'if ({expr} != null) {{ {body_var}.Set("{k}", AlimamaJson.StringsArray({expr})); }}']
    if kind == "longList":
        return [f'if ({expr} != null) {{ {body_var}.Set("{k}", AlimamaJson.LongsArray({expr})); }}']
    if kind == "intList":
        return [f'if ({expr} != null) {{ {body_var}.Set("{k}", AlimamaJson.IntsArray({expr})); }}']
    if kind == "doubleList":
        return [f'if ({expr} != null) {{ {body_var}.Set("{k}", AlimamaJson.DoublesArray({expr})); }}']
    if kind == "json":
        return [f'if ({expr} != null) {{ {body_var}.Set("{k}", (JsonValue){expr}); }}']
    return []


def default_field_init(kind: str) -> str:
    if kind in ("string", "date"):
        return '""'
    if kind == "bizCode":
        return "BizCode.OnebpSearch"
    if kind == "queryDomains":
        return "QueryDomains.Date"
    if kind == "krover":
        return "Krover.KrOverall"
    if kind == "ocpcMarketingAim":
        return "OcpcMarketingAim.Conv"
    if kind == "smoothOption":
        return "SmoothOption.Quick"
    if kind == "dmcType":
        return "DmcType.Normal"
    if kind == "templateType":
        return "TemplateType.Period"
    if kind == "configType":
        return "ConfigType.None"
    if kind == "recScene":
        return "RecScene.BdSys"
    if kind == "opType":
        return "OpType.Add"
    if kind == "dmpShopProfileOption":
        return "DmpShopProfileOption.Categories"
    if kind == "int":
        return "0"
    if kind == "long":
        return "0L"
    if kind == "double":
        return "0.0"
    if kind == "bool":
        return "false"
    return "null"


def emit_special_build_spec(ep: dict) -> list[str] | None:
    """High-fidelity hand-tuned BuildSpec bodies for dynamic/complex BizanSoft requests."""
    cls = ep["zanClass"]
    if cls == "CampaignGetRequest":
        return [
            '        string biz = AlimamaEnumNames.BizCodeStr(this.bizCode);',
            '        string csrf = session.EffectiveOneCsrfId();',
            '        string lpid = session.EffectiveLoginPointId();',
            '        AlimamaRequestSpec spec = new AlimamaRequestSpec(AlimamaGateway.One, "POST", "/campaign/horizontal/findPage.json")',
            '            .AddQuery("_aem_uid", AlimamaSign.NextAemUid())',
            '            .AddQuery("lite2", "false")',
            '            .AddQuery("bizCode", biz);',
            '        if (csrf.Length > 0) { spec.AddQuery("csrfId", csrf); }',
            '        string sTime = this.startTime.Length > 0 ? this.startTime : AlimamaSign.TodayStr();',
            '        string eTime = this.endTime.Length > 0 ? this.endTime : sTime;',
            '        string effEq = this.effectEqual.Length > 0 ? this.effectEqual : "7";',
            '        string unify = this.unifyType.Length > 0 ? this.unifyType : "zhai";',
            '        JsonValue cond = JsonValue.NewObject();',
            '        cond.Set("adzonePkgIdList", AlimamaJson.StringsArray(this.adzonePkgIdList));',
            '        cond.Set("startTime", JsonValue.NewStr(sTime));',
            '        cond.Set("endTime", JsonValue.NewStr(eTime));',
            '        cond.Set("isRt", JsonValue.NewBool(AlimamaSign.IsToday(sTime)));',
            '        JsonValue srcList = JsonValue.NewArray();',
            '        srcList.Append(JsonValue.NewStr("scene"));',
            '        srcList.Append(JsonValue.NewStr(this.itemSelectedMode.Length > 0 ? "campaignShopGroup_list" : "campaign_list"));',
            '        cond.Set("sourceList", srcList);',
            '        if (biz != "onebpSearch" && biz != "onebpDisplay") {',
            '            cond.Set("effectEqual", JsonValue.NewStr(effEq));',
            '            cond.Set("unifyType", JsonValue.NewStr((this.bizCode == BizCode.OnebpSite && this.pb) ? "real_whole_site" : unify));',
            '        }',
            '        JsonValue condList = JsonValue.NewArray();',
            '        condList.Append(cond);',
            '        JsonValue rptQuery = JsonValue.NewObject();',
            '        rptQuery.Set("fields", JsonValue.NewStr(AlimamaDefines.JoinFields(this.fields, this.bizCode)));',
            '        rptQuery.Set("conditionList", condList);',
            '        JsonValue body = JsonValue.NewObject();',
            '        body.Set("bizCode", JsonValue.NewStr(biz));',
            '        body.Set("lite2", JsonValue.NewBool(false));',
            '        body.Set("adzoneRequired", JsonValue.NewBool(true));',
            '        body.Set("adgroupRequired", JsonValue.NewBool(this.bizCode != BizCode.OnebpSearch));',
            '        body.Set("offset", JsonValue.NewStr(Convert.ToString(this.offset)));',
            '        body.Set("pageSize", JsonValue.NewStr(Convert.ToString(this.pageSize > 0 ? this.pageSize : 100)));',
            '        body.Set("orderField", JsonValue.NewStr(""));',
            '        body.Set("orderBy", JsonValue.NewStr(""));',
            '        if (csrf.Length > 0) { body.Set("csrfId", JsonValue.NewStr(csrf)); }',
            '        if (lpid.Length > 0) { body.Set("loginPointId", JsonValue.NewStr(lpid)); }',
            '        body.Set("rptQuery", rptQuery);',
            '        if (this.bizCode == BizCode.OnebpSearch) {',
            '            JsonValue det = JsonValue.NewArray();',
            '            det.Append(JsonValue.NewStr("first_place"));',
            '            body.Set("searchDetentTypeList", det);',
            '        }',
            '        if (this.statusList != null && this.statusList.Count > 0) {',
            '            body.Set("statusList", AlimamaJson.StringsArray(this.statusList));',
            '        }',
            '        if (this.itemSelectedMode.Length > 0) {',
            '            JsonValue modes = JsonValue.NewArray();',
            '            modes.Append(JsonValue.NewStr("shop"));',
            '            modes.Append(JsonValue.NewStr("group"));',
            '            body.Set("itemSelectedModeList", modes);',
            '        }',
            '        if (this.bizCode == BizCode.OnebpSite) {',
            '            body.PutInt("queryRuleAuto", 1L);',
            '            JsonValue scenes = JsonValue.NewArray();',
            '            if (this.pb) {',
            '                scenes.Append(JsonValue.NewStr("promotion_scene_cost_ratio"));',
            '            } else {',
            '                scenes.Append(JsonValue.NewStr("promotion_scene_site"));',
            '                scenes.Append(JsonValue.NewStr("promotion_scene_site_package"));',
            '            }',
            '            body.Set("promotionSceneList", scenes);',
            '        }',
            '        spec.SetJsonBody(body);',
            '        this.ApplyOverrides(spec);',
            '        return spec;',
        ]

    if cls == "AdGroupGetRequest":
        return [
            '        string biz = AlimamaEnumNames.BizCodeStr(this.bizCode);',
            '        string csrf = session.EffectiveOneCsrfId();',
            '        string lpid = session.EffectiveLoginPointId();',
            '        bool isShop = this.itemSelectedMode == "shop";',
            '        string path = isShop ? "/item/horizontal/findPage.json" : "/adgroup/horizontal/findPage.json";',
            '        AlimamaRequestSpec spec = new AlimamaRequestSpec(AlimamaGateway.One, isShop ? "GET" : "POST", path)',
            '            .AddQuery("_aem_uid", AlimamaSign.NextAemUid())',
            '            .AddQuery("lite2", "false")',
            '            .AddQuery("bizCode", biz);',
            '        if (csrf.Length > 0) { spec.AddQuery("csrfId", csrf); }',
            '        string sTime = this.startTime.Length > 0 ? this.startTime : AlimamaSign.TodayStr();',
            '        string eTime = this.endTime.Length > 0 ? this.endTime : sTime;',
            '        JsonValue cond = JsonValue.NewObject();',
            '        cond.Set("adzonePkgIdList", AlimamaJson.StringsArray(this.adzonePkgIdList));',
            '        cond.Set("startTime", JsonValue.NewStr(sTime));',
            '        cond.Set("endTime", JsonValue.NewStr(eTime));',
            '        cond.Set("isRt", JsonValue.NewBool(AlimamaSign.IsToday(sTime)));',
            '        JsonValue condList = JsonValue.NewArray();',
            '        condList.Append(cond);',
            '        JsonValue rptQuery = JsonValue.NewObject();',
            '        rptQuery.Set("fields", JsonValue.NewStr(AlimamaDefines.JoinFields(this.fields, this.bizCode)));',
            '        rptQuery.Set("conditionList", condList);',
            '        JsonValue body = JsonValue.NewObject();',
            '        body.Set("bizCode", JsonValue.NewStr(biz));',
            '        body.Set("lite2", JsonValue.NewBool(false));',
            '        body.PutInt("offset", (long)this.offset);',
            '        body.PutInt("pageSize", (long)(this.pageSize > 0 ? this.pageSize : 100));',
            '        if (csrf.Length > 0) { body.Set("csrfId", JsonValue.NewStr(csrf)); }',
            '        if (lpid.Length > 0) { body.Set("loginPointId", JsonValue.NewStr(lpid)); }',
            '        if (this.campaignId != null && this.campaignId.Count > 0) { body.Set("campaignIdList", AlimamaJson.LongsArray(this.campaignId)); }',
            '        if (this.statusList != null && this.statusList.Count > 0) { body.Set("statusList", AlimamaJson.StringsArray(this.statusList)); }',
            '        body.Set("rptQuery", rptQuery);',
            '        if (isShop) {',
            '            spec.AddQuery("query", body.ToJson());',
            '        } else {',
            '            spec.SetJsonBody(body);',
            '        }',
            '        this.ApplyOverrides(spec);',
            '        return spec;',
        ]

    if cls == "AdGroupUpdatePartRequest":
        return [
            '        string biz = AlimamaEnumNames.BizCodeStr(this.bizCode);',
            '        string csrf = session.EffectiveOneCsrfId();',
            '        string lpid = session.EffectiveLoginPointId();',
            '        bool isSite = this.adGroupSiteList != null;',
            '        string path = isSite ? "/item/updatePart.json" : "/adgroup/updatePart.json";',
            '        AlimamaRequestSpec spec = new AlimamaRequestSpec(AlimamaGateway.One, "POST", path)',
            '            .AddQuery("_aem_uid", AlimamaSign.NextAemUid())',
            '            .AddQuery("lite2", "false")',
            '            .AddQuery("bizCode", biz);',
            '        if (csrf.Length > 0) { spec.AddQuery("csrfId", csrf); }',
            '        JsonValue body = JsonValue.NewObject();',
            '        body.Set("bizCode", JsonValue.NewStr(biz));',
            '        body.Set("lite2", JsonValue.NewBool(false));',
            '        if (csrf.Length > 0) { body.Set("csrfId", JsonValue.NewStr(csrf)); }',
            '        if (lpid.Length > 0) { body.Set("loginPointId", JsonValue.NewStr(lpid)); }',
            '        if (this.adGroupSiteList != null) { body.Set("itemList", (JsonValue)this.adGroupSiteList); }',
            '        if (this.adGroupList != null) { body.Set("adgroupList", (JsonValue)this.adGroupList); }',
            '        spec.SetJsonBody(body);',
            '        this.ApplyOverrides(spec);',
            '        return spec;',
        ]

    if cls == "OneShopSumReportRequest":
        return [
            '        string biz = AlimamaEnumNames.BizCodeStr(this.bizCode);',
            '        string csrf = this.csrfId.Length > 0 ? this.csrfId : session.EffectiveOneCsrfId();',
            '        string lpid = this.loginPointId.Length > 0 ? this.loginPointId : session.EffectiveLoginPointId();',
            '        AlimamaRequestSpec spec = new AlimamaRequestSpec(AlimamaGateway.One, "POST", "/report/query.json")',
            '            .AddQuery("_aem_uid", AlimamaSign.NextAemUid())',
            '            .AddQuery("lite2", "false")',
            '            .AddQuery("bizCode", biz);',
            '        if (csrf.Length > 0) { spec.AddQuery("csrfId", csrf); }',
            '        string sTime = this.startDate.Length > 0 ? this.startDate : AlimamaSign.TodayStr();',
            '        string eTime = this.endDate.Length > 0 ? this.endDate : sTime;',
            '        JsonValue body = JsonValue.NewObject();',
            '        body.Set("bizCode", JsonValue.NewStr(biz));',
            '        body.Set("mx_bizCode", JsonValue.NewStr(biz));',
            '        body.Set("startTime", JsonValue.NewStr(sTime));',
            '        body.Set("endTime", JsonValue.NewStr(eTime));',
            '        if (this.campaignId > 0L) { body.PutInt("campaignId", this.campaignId); }',
            '        if (csrf.Length > 0) { body.Set("csrfId", JsonValue.NewStr(csrf)); }',
            '        if (lpid.Length > 0) { body.Set("loginPointId", JsonValue.NewStr(lpid)); }',
            '        spec.SetJsonBody(body);',
            '        this.ApplyOverrides(spec);',
            '        return spec;',
        ]

    if cls == "DmpShopProfileOptionRequest":
        return [
            '        string subPath = "shop/cate";',
            '        if (this.option == DmpShopProfileOption.MainCategory) { subPath = "shop/main/cate"; }',
            '        else if (this.option == DmpShopProfileOption.DeliveryTypes) { subPath = "tag/deliver/config"; }',
            '        string tb = this.tbToken.Length > 0 ? this.tbToken : session.EffectiveTbToken("dmp.taobao.com");',
            '        string csrf = this.csrfId.Length > 0 ? this.csrfId : session.EffectiveDmpCsrfId();',
            '        AlimamaRequestSpec spec = new AlimamaRequestSpec(AlimamaGateway.Dmp, "GET", "/api_2/" + subPath)',
            '            .SetReferer("https://dmp.taobao.com/index_new.html")',
            '            .AddQuery("bizCode", "dmp")',
            '            .AddQuery("_tb_token_", tb)',
            '            .AddQuery("_csrf", csrf)',
            '            .AddQuery("csrfId", csrf);',
            '        if (this.option == DmpShopProfileOption.DeliveryTypes) { spec.AddQuery("sceneCode", "analysisInsight"); }',
            '        this.ApplyOverrides(spec);',
            '        return spec;',
        ]

    if cls == "DmpShopTagAnalysisRequest":
        return [
            '        string path = "/api_2/analysis/tag/" + Convert.ToString(this.tag);',
            '        string tb = this.tbToken.Length > 0 ? this.tbToken : (session.DmpToken.Length > 0 ? session.DmpToken : session.EffectiveTbToken("dmp.taobao.com"));',
            '        string xsrf = this.xsrfToken.Length > 0 ? this.xsrfToken : session.EffectiveDmpXsrfToken();',
            '        AlimamaRequestSpec spec = new AlimamaRequestSpec(AlimamaGateway.Dmp, "POST", path)',
            '            .SetReferer("https://dmp.taobao.com/index_new.html")',
            '            .SetOrigin("https://dmp.taobao.com")',
            '            .AddQuery("bizCode", "dmp")',
            '            .AddQuery("_tb_token_", tb)',
            '            .AddQuery("_csrf", xsrf)',
            '            .AddQuery("csrfId", xsrf);',
            '        JsonValue body = JsonValue.NewObject();',
            '        body.Set("version", JsonValue.NewStr("2.0"));',
            '        body.Set("needUnknown", JsonValue.NewBool(false));',
            '        if (this.crowd != null) { body.Set("crowd", (JsonValue)this.crowd); }',
            '        if (this.categoryId.Length > 0) {',
            '            JsonValue eq = JsonValue.NewObject();',
            '            JsonValue it = JsonValue.NewArray();',
            '            it.Append(JsonValue.NewStr("ctr"));',
            '            it.Append(JsonValue.NewStr("ppc"));',
            '            eq.Set("indexTypes", it);',
            '            eq.Set("cateId", JsonValue.NewStr(this.categoryId));',
            '            eq.PutInt("deliverType", (long)this.deliverType);',
            '            body.Set("effectQuery", eq);',
            '        }',
            '        spec.SetJsonBody(body);',
            '        this.ApplyOverrides(spec);',
            '        return spec;',
        ]

    if cls == "SucaiOssUploadRequest":
        return [
            '        string host = AlimamaJson.GetString(this.sucaiResourcesSignature, "host", "");',
            '        string url = AlimamaJson.GetString(this.sucaiResourcesSignature, "url", "");',
            '        if (host.Length == 0 && url.Length > 0) {',
            '            host = url;',
            '            if (host.StartsWith("https://")) { host = host.Substring(8); }',
            '            else if (host.StartsWith("http://")) { host = host.Substring(7); }',
            '            else if (host.StartsWith("//")) { host = host.Substring(2); }',
            '            int sl = host.IndexOf("/");',
            '            if (sl > 0) { host = host.Substring(0, sl); }',
            '        }',
            '        AlimamaRequestSpec spec = new AlimamaRequestSpec(AlimamaGateway.Custom, "POST", "/")',
            '            .SetCustomServer(host, 443, true)',
            '            .SetReferer("https://sale.taobao.com/index.html")',
            '            .SetCookieScope(AlimamaCookieScope.None)',
            '            .SetEnvelopeMode(AlimamaEnvelopeMode.Raw);',
            '        AlimamaMultipart mp = new AlimamaMultipart();',
            '        JsonValue? prm = AlimamaJson.GetValue(this.sucaiResourcesSignature, "Params");',
            '        if (prm == null) { prm = AlimamaJson.GetValue(this.sucaiResourcesSignature, "params"); }',
            '        string fName = AlimamaJson.GetString(this.sucaiResourcesSignature, "fileName", "upload.bin");',
            '        mp.AddField("name", fName);',
            '        mp.AddField("key", AlimamaJson.GetString(prm, "key", ""));',
            '        mp.AddField("policy", AlimamaJson.GetString(prm, "policy", ""));',
            '        mp.AddField("OSSAccessKeyId", AlimamaJson.GetString(prm, "OSSAccessKeyId", ""));',
            '        mp.AddField("success_action_status", AlimamaJson.GetString(prm, "success_action_status", "200"));',
            '        mp.AddField("signature", AlimamaJson.GetString(prm, "signature", ""));',
            '        mp.AddField("x-oss-object-acl", AlimamaJson.GetString(prm, "x_oss_object_ac", AlimamaJson.GetString(prm, "x-oss-object-acl", "")));',
            '        if (this.file != null) { mp.AddFile("file", fName, "application/octet-stream", (byte[])this.file); }',
            '        spec.SetMultipart(mp);',
            '        this.ApplyOverrides(spec);',
            '        return spec;',
        ]

    return None


def generate_request_class(ep: dict) -> str:
    cls = ep["zanClass"]
    lines = []
    lines.append(f"// 对应 BizanSoft: {ep['sourceFile']} ({ep['httpMethod']} {ep['path']})")
    lines.append(f"public class {cls} {{")

    # Fields for constructor parameters
    for prm in ep["params"]:
        lines.append(f"    private {prm['zanType']} {prm['name']};")

    # Extra escape-hatch fields
    lines.append("    private Dictionary<string, string>? extraQuery;")
    lines.append("    private JsonValue? extraBody;")
    lines.append("    private Dictionary<string, string>? extraForm;")
    lines.append("    private Dictionary<string, string>? extraHeaders;")
    lines.append("    private string customReferer;")
    lines.append("    private string customOrigin;")
    lines.append("")

    # Constructor
    lines.append(f"    public {cls}() {{")
    for prm in ep["params"]:
        lines.append(f"        this.{prm['name']} = {default_field_init(prm['kind'])};")
    lines.append("        this.extraQuery = null;")
    lines.append("        this.extraBody = null;")
    lines.append("        this.extraForm = null;")
    lines.append("        this.extraHeaders = null;")
    lines.append('        this.customReferer = "";')
    lines.append('        this.customOrigin = "";')
    lines.append("    }")
    lines.append("")

    # Fluent parameter setters
    for prm in ep["params"]:
        p = prm["name"]
        s = prm["setter"]
        zt = prm["zanType"]
        lines.append(f"    public {cls} {s}({zt} val) {{")
        if prm["kind"] in ("string", "date"):
            lines.append(f'        this.{p} = val == null ? "" : val;')
        else:
            lines.append(f"        this.{p} = val;")
        lines.append("        return this;")
        lines.append("    }")
        lines.append("")

    # Escape hatch setters
    lines.append(f"    public {cls} Query(string key, string val) {{")
    lines.append("        if (this.extraQuery == null) { this.extraQuery = new Dictionary<string, string>(); }")
    lines.append('        this.extraQuery[key] = val == null ? "" : val;')
    lines.append("        return this;")
    lines.append("    }")
    lines.append("")
    lines.append(f"    public {cls} BodyField(string key, JsonValue? val) {{")
    lines.append("        if (val == null) { return this; }")
    lines.append("        if (this.extraBody == null) { this.extraBody = JsonValue.NewObject(); }")
    lines.append("        ((JsonValue)this.extraBody).Set(key, (JsonValue)val);")
    lines.append("        return this;")
    lines.append("    }")
    lines.append("")
    lines.append(f"    public {cls} FormField(string key, string val) {{")
    lines.append("        if (this.extraForm == null) { this.extraForm = new Dictionary<string, string>(); }")
    lines.append('        this.extraForm[key] = val == null ? "" : val;')
    lines.append("        return this;")
    lines.append("    }")
    lines.append("")
    lines.append(f"    public {cls} Header(string key, string val) {{")
    lines.append("        if (this.extraHeaders == null) { this.extraHeaders = new Dictionary<string, string>(); }")
    lines.append('        this.extraHeaders[key] = val == null ? "" : val;')
    lines.append("        return this;")
    lines.append("    }")
    lines.append("")
    lines.append(f"    public {cls} Referer(string referer) {{")
    lines.append('        this.customReferer = referer == null ? "" : referer;')
    lines.append("        return this;")
    lines.append("    }")
    lines.append("")
    lines.append(f"    public {cls} Origin(string origin) {{")
    lines.append('        this.customOrigin = origin == null ? "" : origin;')
    lines.append("        return this;")
    lines.append("    }")
    lines.append("")

    # ApplyOverrides helper
    lines.append("    private void ApplyOverrides(AlimamaRequestSpec spec) {")
    lines.append('        if (this.customReferer.Length > 0) { spec.SetReferer(this.customReferer); }')
    lines.append('        if (this.customOrigin.Length > 0) { spec.SetOrigin(this.customOrigin); }')
    lines.append("        if (this.extraQuery != null) {")
    lines.append("            List<string> qk = this.extraQuery.Keys;")
    lines.append("            for (int i = 0; i < qk.Count; i = i + 1) {")
    lines.append('                string qv = "";')
    lines.append("                if (this.extraQuery.TryGetValue(qk[i], out qv)) { spec.AddQuery(qk[i], qv); }")
    lines.append("            }")
    lines.append("        }")
    lines.append("        if (this.extraBody != null) {")
    lines.append("            JsonValue eb = (JsonValue)this.extraBody;")
    lines.append("            JsonValue dst = spec.EnsureJsonBody();")
    lines.append("            for (int i = 0; i < eb.Count(); i = i + 1) {")
    lines.append("                JsonValue? ev = eb.ValAt(i);")
    lines.append("                if (ev != null) { dst.Set(eb.KeyAt(i), (JsonValue)ev); }")
    lines.append("            }")
    lines.append("        }")
    lines.append("        if (this.extraForm != null) {")
    lines.append("            List<string> fk = this.extraForm.Keys;")
    lines.append("            for (int i = 0; i < fk.Count; i = i + 1) {")
    lines.append('                string fv = "";')
    lines.append("                if (this.extraForm.TryGetValue(fk[i], out fv)) { spec.AddForm(fk[i], fv); }")
    lines.append("            }")
    lines.append("        }")
    lines.append("        if (this.extraHeaders != null) {")
    lines.append("            List<string> hk = this.extraHeaders.Keys;")
    lines.append("            for (int i = 0; i < hk.Count; i = i + 1) {")
    lines.append('                string hv = "";')
    lines.append("                if (this.extraHeaders.TryGetValue(hk[i], out hv)) { spec.AddHeader(hk[i], hv); }")
    lines.append("            }")
    lines.append("        }")
    lines.append("    }")
    lines.append("")

    # BuildSpec(AlimamaSession session)
    lines.append("    public AlimamaRequestSpec BuildSpec(AlimamaSession session) {")
    special = emit_special_build_spec(ep)
    if special is not None:
        lines.extend(special)
    elif ep["mtop"] is not None:
        mtop = ep["mtop"]
        has_istaobao = any(p["name"] == "istaobao" for p in ep["params"])
        if mtop["isTaobaoSwitch"] and has_istaobao:
            tmpl = mtop["apiTemplate"]
            pre, post = tmpl.split("{tb}", 1)
            lines.append(f'        string apiName = "{esc(pre)}" + (this.istaobao ? "taobao" : "tmall") + "{esc(post)}";')
        else:
            lines.append(f'        string apiName = "{esc(mtop["api"])}";')
        lines.append(f'        string ver = "{esc(mtop["version"])}";')
        lines.append('        string ts = AlimamaSign.NowMsStr();')
        lines.append('        string token = session.EffectiveH5Token();')
        lines.append('        string appKey = session.H5AppKey.Length > 0 ? session.H5AppKey : AlimamaDefines.DefaultH5AppKey;')
        # Build MTOP data JSON from params
        lines.append('        JsonValue dataObj = JsonValue.NewObject();')
        for prm in ep["params"]:
            if prm["name"] == "istaobao":
                continue
            for st in emit_body_set("dataObj", prm["wireKey"], f"this.{prm['name']}", prm["kind"]):
                lines.append("        " + st)
        lines.append('        string dataStr = dataObj.ToJson();')
        lines.append('        string sign = AlimamaSign.SignMtopH5(token, ts, appKey, dataStr);')
        lines.append(f'        AlimamaRequestSpec spec = new AlimamaRequestSpec(AlimamaGateway.ShopH5, "{ep["httpMethod"]}", "/h5/" + apiName + "/" + ver + "/")')
        lines.append(f'            .AddQuery("jsv", "{esc(mtop["jsv"])}")')
        lines.append('            .AddQuery("appKey", appKey)')
        lines.append('            .AddQuery("t", ts)')
        lines.append('            .AddQuery("sign", sign)')
        lines.append('            .AddQuery("api", apiName)')
        lines.append('            .AddQuery("v", ver)')
        lines.append(f'            .AddQuery("type", "{esc(mtop["type"])}")')
        lines.append('            .AddQuery("dataType", "json")')
        lines.append('            .AddHeader("accept", "application/json")')
        lines.append('            .SetOrigin("https://qn.taobao.com");')
        if ep["referer"]:
            lines.append(f'        spec.SetReferer("{esc(ep["referer"])}");')
        if ep["httpMethod"] == "GET":
            lines.append('        spec.AddQuery("data", dataStr);')
        else:
            lines.append('        spec.AddForm("data", dataStr);')
            lines.append('        spec.SetContentType("application/x-www-form-urlencoded");')
        lines.append("        this.ApplyOverrides(spec);")
        lines.append("        return spec;")
    else:
        fl = ep["flags"]
        lines.append(f'        AlimamaRequestSpec spec = new AlimamaRequestSpec(AlimamaGateway.{ep["gateway"]}, "{ep["httpMethod"]}", "{esc(ep["path"])}");')
        if ep["referer"]:
            lines.append(f'        spec.SetReferer("{esc(ep["referer"])}");')
        if fl["originHeader"]:
            lines.append(f'        spec.SetOrigin("https://" + AlimamaGatewayInfo.DefaultHost(AlimamaGateway.{ep["gateway"]}));')
        if fl["acceptHeader"]:
            lines.append(f'        spec.AddHeader("accept", "{esc(fl["acceptHeader"])}");')
        if fl["rawEnvelope"]:
            lines.append("        spec.SetEnvelopeMode(AlimamaEnvelopeMode.Raw);")
        if fl["sycmTransit"]:
            lines.append('        if (session.SycmTransitId.Length > 0) { spec.AddHeader("transit-id", session.SycmTransitId); }')

        # Static query pairs embedded in C# URL
        for qk, qv in ep["staticQuery"]:
            lines.append(f'        spec.AddQuery("{esc(qk)}", "{esc(qv)}");')

        # Determine bizCode expression if available
        biz_prm = next((p for p in ep["params"] if p["kind"] == "bizCode"), None)
        biz_expr = f'AlimamaEnumNames.BizCodeStr(this.{biz_prm["name"]})' if biz_prm else '"universalBP"'

        if fl["aemUid"]:
            lines.append('        spec.AddQuery("_aem_uid", AlimamaSign.NextAemUid());')
        if fl["lite2Query"]:
            lines.append('        spec.AddQuery("lite2", "false");')
        if fl["bizCodeQuery"]:
            if ep["domain"] == "Dmp" and biz_prm is None:
                lines.append('        spec.AddQuery("bizCode", "dmp");')
            else:
                lines.append(f'        spec.AddQuery("bizCode", {biz_expr});')
        if fl["tbTokenQuery"]:
            tb_expr = "session.DmpToken.Length > 0 ? session.DmpToken : session.EffectiveTbToken()" if fl["dmpToken"] else "session.EffectiveTbToken()"
            lines.append(f'        string tbTok = {tb_expr};')
            lines.append('        if (tbTok.Length > 0) { spec.AddQuery("_tb_token_", tbTok); }')
        if fl["csrfQuery"] or fl["underCsrfQuery"]:
            if fl["dmpXsrf"]:
                lines.append('        string qCsrf = session.EffectiveDmpXsrfToken();')
            elif fl["dmpCsrf"] or ep["domain"] == "Dmp":
                lines.append('        string qCsrf = session.EffectiveDmpCsrfId();')
            else:
                lines.append('        string qCsrf = session.EffectiveOneCsrfId();')
            if fl["csrfQuery"]:
                lines.append('        if (qCsrf.Length > 0) { spec.AddQuery("csrfId", qCsrf); }')
            if fl["underCsrfQuery"]:
                lines.append('        if (qCsrf.Length > 0) { spec.AddQuery("_csrf", qCsrf); }')

        if ep["domain"] == "Sycm":
            lines.append('        spec.AddQuery("_", AlimamaSign.NowMsStr());')

        # Wire parameters into query / json / form
        if ep["bodyKind"] == "json":
            lines.append("        JsonValue body = JsonValue.NewObject();")
            if fl["bizCodeBody"]:
                lines.append(f'        body.Set("bizCode", JsonValue.NewStr({biz_expr}));')
            if fl["lite2Body"]:
                lines.append('        body.Set("lite2", JsonValue.NewBool(false));')
            if fl["csrfBody"]:
                lines.append('        string bCsrf = session.EffectiveOneCsrfId();')
                lines.append('        if (bCsrf.Length > 0) { body.Set("csrfId", JsonValue.NewStr(bCsrf)); }')
            if fl["loginPointBody"]:
                lines.append('        string bLpid = session.EffectiveLoginPointId();')
                lines.append('        if (bLpid.Length > 0) { body.Set("loginPointId", JsonValue.NewStr(bLpid)); }')
            for prm in ep["params"]:
                if prm["wireTarget"] == "query":
                    if prm["kind"] in ("string", "date"):
                        lines.append(f'        if (this.{prm["name"]}.Length > 0) {{ spec.AddQuery("{esc(prm["wireKey"])}", this.{prm["name"]}); }}')
                    else:
                        val_e = emit_value_to_string(f'this.{prm["name"]}', prm["kind"])
                        lines.append(f'        spec.AddQuery("{esc(prm["wireKey"])}", {val_e});')
                else:
                    for st in emit_body_set("body", prm["wireKey"], f'this.{prm["name"]}', prm["kind"]):
                        lines.append("        " + st)
            lines.append("        spec.SetJsonBody(body);")
        elif ep["bodyKind"] == "form":
            if fl["dynamicToken"]:
                lines.append("        long dynTs = AlimamaSign.NowMs();")
                lines.append('        string dynTok = session.EffectiveDynamicToken(dynTs);')
                lines.append('        if (dynTok.Length > 0) { spec.AddForm("dynamicToken", dynTok); }')
                lines.append('        spec.AddForm("timeStr", Convert.ToString(dynTs));')
            for prm in ep["params"]:
                if prm["wireTarget"] == "query":
                    if prm["kind"] in ("string", "date"):
                        lines.append(f'        if (this.{prm["name"]}.Length > 0) {{ spec.AddQuery("{esc(prm["wireKey"])}", this.{prm["name"]}); }}')
                    else:
                        val_e = emit_value_to_string(f'this.{prm["name"]}', prm["kind"])
                        lines.append(f'        spec.AddQuery("{esc(prm["wireKey"])}", {val_e});')
                else:
                    if prm["kind"] in ("string", "date"):
                        lines.append(f'        if (this.{prm["name"]}.Length > 0) {{ spec.AddForm("{esc(prm["wireKey"])}", this.{prm["name"]}); }}')
                    elif prm["kind"] == "stringDict":
                        lines.append(f"        if (this.{prm['name']} != null) {{")
                        lines.append(f"            List<string> dk = this.{prm['name']}.Keys;")
                        lines.append("            for (int di = 0; di < dk.Count; di = di + 1) {")
                        lines.append('                string dv = "";')
                        lines.append(f"                if (this.{prm['name']}.TryGetValue(dk[di], out dv)) {{ spec.AddForm(dk[di], dv); }}")
                        lines.append("            }")
                        lines.append("        }")
                    else:
                        val_e = emit_value_to_string(f'this.{prm["name"]}', prm["kind"])
                        lines.append(f'        spec.AddForm("{esc(prm["wireKey"])}", {val_e});')
        else:
            for prm in ep["params"]:
                if prm["kind"] in ("string", "date"):
                    lines.append(f'        if (this.{prm["name"]}.Length > 0) {{ spec.AddQuery("{esc(prm["wireKey"])}", this.{prm["name"]}); }}')
                elif prm["kind"] == "stringDict":
                    lines.append(f"        if (this.{prm['name']} != null) {{")
                    lines.append(f"            List<string> dk = this.{prm['name']}.Keys;")
                    lines.append("            for (int di = 0; di < dk.Count; di = di + 1) {")
                    lines.append('                string dv = "";')
                    lines.append(f"                if (this.{prm['name']}.TryGetValue(dk[di], out dv)) {{ spec.AddQuery(dk[di], dv); }}")
                    lines.append("            }")
                    lines.append("        }")
                else:
                    val_e = emit_value_to_string(f'this.{prm["name"]}', prm["kind"])
                    lines.append(f'        spec.AddQuery("{esc(prm["wireKey"])}", {val_e});')

        lines.append("        this.ApplyOverrides(spec);")
        lines.append("        return spec;")

    lines.append("    }")
    lines.append("}")
    return "\n".join(lines)


def generate_api_module(dom: str, sub: str, eps: list[dict]) -> tuple[dict[str, str], str]:
    """Return ({'<ClassName>.zan': content, ...}, api_file_content) with 1 Request class per file."""
    if dom == "One":
        ns = f"Zan.Sdk.Alimama.One.Api.{sub}"
        api_cls = f"One{sub}Api"
    else:
        ns = f"Zan.Sdk.Alimama.{dom}.Api"
        api_cls = f"{dom}Api"

    # One file per Request class (matching Zan.Sdk.Taobao / Zan.Sdk.Jd / Zan.Sdk.OceanEngine convention)
    req_files: dict[str, str] = {}
    for ep in eps:
        req_lines = [
            "// 由 scripts/generate_alimama_sdk.py 对标 BizanSoft 自动生成 —— 请勿手工编辑。",
            "",
            "using System;",
            "using System.Json;",
            "using Zan.Sdk.Alimama;",
            "",
            f"namespace {ns};",
            "",
            generate_request_class(ep),
        ]
        req_files[f"{ep['zanClass']}.zan"] = "\n".join(req_lines) + "\n"

    # Api file
    api_lines = [
        "// 由 scripts/generate_alimama_sdk.py 对标 BizanSoft 自动生成 —— 请勿手工编辑。",
        "",
        "using System;",
        "using System.Json;",
        "using Zan.Sdk.Alimama;",
        "using Zan.Sdk.Alimama.Models;",
        "",
        f"namespace {ns};",
        "",
        f"public class {api_cls} {{",
        "    private AlimamaClient client;",
        "",
        f"    public {api_cls}(AlimamaClient client) {{",
        '        if (client == null) { throw new ArgumentException("client 不能为空"); }',
        "        this.client = client;",
        "    }",
        "",
    ]

    for ep in eps:
        cls = ep["zanClass"]
        mb = ep["methodBase"]
        api_lines.append(f"    // {ep['sourceFile']} ({ep['httpMethod']} {ep['path']})")
        api_lines.append(f"    public async AlimamaResponse {mb}Async({cls}? request = null) {{")
        api_lines.append(f"        {cls} req = request == null ? new {cls}() : ({cls})request;")
        api_lines.append("        return await this.client.SendAsync(req.BuildSpec(this.client.Session));")
        api_lines.append("    }")
        api_lines.append("")
        api_lines.append(f"    public async AlimamaResponse {mb}RawAsync(JsonValue? bodyOrQuery = null) {{")
        api_lines.append(f"        {cls} req = new {cls}();")
        api_lines.append("        AlimamaRequestSpec spec = req.BuildSpec(this.client.Session);")
        if ep["bodyKind"] == "json":
            api_lines.append("        if (bodyOrQuery != null && bodyOrQuery.IsObject()) {")
            api_lines.append("            JsonValue dst = spec.EnsureJsonBody();")
            api_lines.append("            for (int i = 0; i < bodyOrQuery.Count(); i = i + 1) {")
            api_lines.append("                JsonValue? v = bodyOrQuery.ValAt(i);")
            api_lines.append("                if (v != null) { dst.Set(bodyOrQuery.KeyAt(i), (JsonValue)v); }")
            api_lines.append("            }")
            api_lines.append("        }")
        else:
            api_lines.append("        if (bodyOrQuery != null && bodyOrQuery.IsObject()) {")
            api_lines.append("            for (int i = 0; i < bodyOrQuery.Count(); i = i + 1) {")
            api_lines.append("                JsonValue? v = bodyOrQuery.ValAt(i);")
            api_lines.append('                if (v != null) { spec.AddQuery(bodyOrQuery.KeyAt(i), v.IsString() ? v.AsString("") : v.ToJson()); }')
            api_lines.append("            }")
            api_lines.append("        }")
        api_lines.append("        return await this.client.SendAsync(spec);")
        api_lines.append("    }")
        api_lines.append("")

    # Add strongly-typed convenience methods for primary paged list queries
    typed_list_extras = {
        ("One", "CampaignGroup"): ("CampaignGroupGetRequest", "GetAsync", "List<CampaignGroupModel>", "AsCampaignGroups"),
        ("One", "Campaign"): ("CampaignGetRequest", "GetAsync", "List<CampaignModel>", "AsCampaigns"),
        ("One", "AdGroup"): ("AdGroupGetRequest", "GetAsync", "List<AdGroupModel>", "AsAdGroups"),
        ("One", "Keyword"): ("KeyWordGetRequest", "GetAsync", "List<KeywordModel>", "AsKeywords"),
        ("One", "WordPackage"): ("WordpackagePageGetRequest", "PageGetAsync", "List<WordPackageModel>", "AsWordPackages"),
        ("One", "Crowd"): ("CrowdGetRequest", "GetAsync", "List<CrowdModel>", "AsCrowds"),
        ("One", "AdZone"): ("AdzoneGetRequest", "GetAsync", "List<AdzoneModel>", "AsAdzones"),
        ("One", "Creative"): ("CreativeGetRequest", "GetAsync", "List<CreativeModel>", "AsCreatives"),
    }
    if (dom, sub) in typed_list_extras:
        req_cls, call_meth, _, _ = typed_list_extras[(dom, sub)]
        api_lines.append(f"    // 强类型分页结果封装（自动解析 data.list / data.count，支持 As*() 转实体列表）。")
        api_lines.append(f"    public async PagedListModel GetPageAsync({req_cls}? request = null) {{")
        api_lines.append(f"        AlimamaResponse resp = await this.{call_meth}(request);")
        api_lines.append("        return PagedListModel.FromResponse(resp);")
        api_lines.append("    }")
        api_lines.append("")

    if dom == "One" and sub == "Core":
        api_lines.append("    // 强类型访问校验（自动解析 memberInfo / csrfId / loginPointId）。")
        api_lines.append("    public async MemberAccessInfo CheckAccessInfoAsync() {")
        api_lines.append("        AlimamaResponse resp = await this.MemberCheckAccessAsync(new MemberCheckAccessRequest());")
        api_lines.append("        return MemberAccessInfo.FromResponse(resp);")
        api_lines.append("    }")
        api_lines.append("")

    api_lines.append("}")
    return (req_files, "\n".join(api_lines))


def generate_domain_clients(by_mod: dict) -> dict[str, str]:
    files = {}
    # OneClient with all 13 module factories
    one_subs = sorted([sub for (dom, sub) in by_mod.keys() if dom == "One"])
    lines = [
        "// 由 scripts/generate_alimama_sdk.py 自动生成 —— 请勿手工编辑。",
        "",
        "using System;",
        "using Zan.Sdk.Alimama;",
    ]
    for sub in one_subs:
        lines.append(f"using Zan.Sdk.Alimama.One.Api.{sub};")
    lines.extend([
        "",
        "namespace Zan.Sdk.Alimama.One;",
        "",
        "// 万相台无界（one.alimama.com）领域客户端，聚合全部 13 个业务模块（116 个接口）。",
        "public class OneClient {",
        "    private AlimamaClient client;",
        "",
        "    public OneClient(AlimamaClient client) {",
        '        if (client == null) { throw new ArgumentException("client 不能为空"); }',
        "        this.client = client;",
        "    }",
        "",
        "    public AlimamaClient BaseClient { get { return this.client; } }",
        "",
    ])
    for sub in one_subs:
        lines.append(f"    public One{sub}Api {sub}() {{ return new One{sub}Api(this.client); }}")
    lines.append("}")
    files[os.path.join(SRC_ROOT, "One", "OneClient.zan")] = "\n".join(lines) + "\n"

    # Other 6 domain clients
    for dom in ["Dmp", "Shop", "Sycm", "Hemaos"]:
        c_lines = [
            "// 由 scripts/generate_alimama_sdk.py 自动生成 —— 请勿手工编辑。",
            "",
            "using System;",
            "using Zan.Sdk.Alimama;",
            f"using Zan.Sdk.Alimama.{dom}.Api;",
            "",
            f"namespace Zan.Sdk.Alimama.{dom};",
            "",
            f"// {dom} 领域客户端（对标 BizanSoft/Api/{dom}）。",
            f"public class {dom}Client {{",
            "    private AlimamaClient client;",
            "",
            f"    public {dom}Client(AlimamaClient client) {{",
            '        if (client == null) { throw new ArgumentException("client 不能为空"); }',
            "        this.client = client;",
            "    }",
            "",
            "    public AlimamaClient BaseClient { get { return this.client; } }",
            f"    public {dom}Api Api() {{ return new {dom}Api(this.client); }}",
            "}",
        ]
        files[os.path.join(SRC_ROOT, dom, f"{dom}Client.zan")] = "\n".join(c_lines) + "\n"

    return files


def write_or_check(target_files: dict[str, str], check_mode: bool) -> int:
    diffs = 0
    expected_norm = {os.path.normcase(os.path.abspath(p)) for p in target_files.keys()}

    # Detect / remove stale .zan files inside generated domain trees
    for dom in DOMAINS:
        dom_dir = os.path.join(SRC_ROOT, dom)
        if not os.path.isdir(dom_dir):
            continue
        for r, _, fs in os.walk(dom_dir):
            for f in sorted(fs):
                if not f.endswith(".zan"):
                    continue
                fp = os.path.join(r, f)
                if os.path.normcase(os.path.abspath(fp)) not in expected_norm:
                    if check_mode:
                        print(f"STALE: {fp}")
                        diffs += 1
                    else:
                        os.remove(fp)

    for path, content in sorted(target_files.items()):
        if check_mode:
            if not os.path.exists(path):
                print(f"MISSING: {path}")
                diffs += 1
            else:
                cur = open(path, "r", encoding="utf-8").read()
                if cur != content:
                    print(f"DRIFT: {path}")
                    diffs += 1
        else:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w", encoding="utf-8", newline="\n") as fp:
                fp.write(content)
    return diffs


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="Verify generated files without modifying disk")
    args = parser.parse_args()

    endpoints = parse_all_endpoints()
    by_mod = defaultdict(list)
    for ep in endpoints:
        by_mod[(ep["domain"], ep["submodule"])].append(ep)

    target_files: dict[str, str] = {}
    target_files[CATALOG_PATH] = json.dumps(
        {"total": len(endpoints), "domains": DOMAINS, "endpoints": endpoints},
        ensure_ascii=False,
        indent=2,
    ) + "\n"

    for (dom, sub), eps in sorted(by_mod.items()):
        req_files, api_code = generate_api_module(dom, sub, eps)
        if dom == "One":
            mod_dir = os.path.join(SRC_ROOT, "One", "Api", sub)
            api_filename = f"One{sub}Api.zan"
        else:
            mod_dir = os.path.join(SRC_ROOT, dom, "Api")
            api_filename = f"{dom}Api.zan"
        for fname, content in req_files.items():
            target_files[os.path.join(mod_dir, fname)] = content
        target_files[os.path.join(mod_dir, api_filename)] = api_code + "\n"

    target_files.update(generate_domain_clients(by_mod))

    diffs = write_or_check(target_files, args.check)
    if args.check:
        if diffs > 0:
            print(f"Check failed: {diffs} file(s) out of sync.")
            return 1
        print(f"Check passed: {len(target_files)} generated files match ({len(endpoints)} endpoints).")
        return 0

    print(f"Generated {len(target_files)} files covering {len(endpoints)} endpoints across {len(by_mod)} modules:")
    for (dom, sub), eps in sorted(by_mod.items()):
        print(f"  {dom:8s} / {sub:14s}: {len(eps):3d} endpoints")
    return 0


if __name__ == "__main__":
    sys.exit(main())

#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <dwmapi.h>
#include <node_api.h>
#include <algorithm>
#include <cctype>
#include <cstdint>
#include <string>
#include <unordered_map>

namespace {

std::unordered_map<uint32_t, HTHUMBNAIL> g_thumbnails;
uint32_t g_nextThumbId = 1;

void CleanupThumbnails(void* /*arg*/) {
  for (const auto& kv : g_thumbnails) {
    if (kv.second) {
      DwmUnregisterThumbnail(kv.second);
    }
  }
  g_thumbnails.clear();
}

struct FindCtx {
  std::wstring targetLower;
  HWND exactMatch = nullptr;
  HWND substringMatch = nullptr;
};

std::wstring toLower(const std::wstring& s) {
  std::wstring out = s;
  std::transform(out.begin(), out.end(), out.begin(), [](wchar_t c) { return towlower(c); });
  return out;
}

BOOL CALLBACK enumWinProc(HWND hwnd, LPARAM lParam) {
  if (!IsWindowVisible(hwnd)) return TRUE;
  wchar_t buf[512];
  int len = GetWindowTextW(hwnd, buf, 512);
  if (len <= 0) return TRUE;
  std::wstring title = toLower(std::wstring(buf, len));
  auto* ctx = reinterpret_cast<FindCtx*>(lParam);
  if (ctx->targetLower.empty()) return FALSE;

  std::wstring exact = L"eve - " + ctx->targetLower;
  if (title == exact) {
    ctx->exactMatch = hwnd;
    return FALSE;
  }
  if (!ctx->substringMatch &&
      title.rfind(L"eve - ", 0) == 0 &&
      title.find(ctx->targetLower) != std::wstring::npos) {
    ctx->substringMatch = hwnd;
  }
  return TRUE;
}

std::wstring utf8ToWide(const std::string& s) {
  if (s.empty()) return L"";
  int len = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), static_cast<int>(s.size()), nullptr, 0);
  if (len <= 0) return L"";
  std::wstring out(static_cast<size_t>(len), 0);
  MultiByteToWideChar(CP_UTF8, 0, s.c_str(), static_cast<int>(s.size()), &out[0], len);
  return out;
}

bool readUtf8Arg(napi_env env, napi_value val, std::string& out) {
  napi_valuetype type = napi_undefined;
  if (napi_typeof(env, val, &type) != napi_ok || type != napi_string) {
    return false;
  }
  size_t strLen = 0;
  if (napi_get_value_string_utf8(env, val, nullptr, 0, &strLen) != napi_ok) {
    return false;
  }
  if (strLen == 0 || strLen > 512) {
    out.clear();
    return false;
  }
  std::string buf(strLen, '\0');
  if (napi_get_value_string_utf8(env, val, &buf[0], strLen + 1, &strLen) != napi_ok) {
    return false;
  }
  out = std::move(buf);
  return true;
}

bool getIntProp(napi_env env, napi_value obj, const char* name, int32_t& out) {
  napi_valuetype objType = napi_undefined;
  if (napi_typeof(env, obj, &objType) != napi_ok || objType != napi_object) {
    return false;
  }
  napi_value v = nullptr;
  if (napi_get_named_property(env, obj, name, &v) != napi_ok || !v) {
    return false;
  }
  napi_valuetype valType = napi_undefined;
  if (napi_typeof(env, v, &valType) != napi_ok || valType != napi_number) {
    return false;
  }
  return napi_get_value_int32(env, v, &out) == napi_ok;
}

napi_value makeNull(napi_env env) {
  napi_value nullVal = nullptr;
  napi_get_null(env, &nullVal);
  return nullVal;
}

napi_value makeBool(napi_env env, bool value) {
  napi_value b = nullptr;
  napi_get_boolean(env, value, &b);
  return b;
}

napi_value makeUndef(napi_env env) {
  napi_value undef = nullptr;
  napi_get_undefined(env, &undef);
  return undef;
}

napi_value RegisterThumbnail(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value args[2] = {nullptr, nullptr};
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc < 2) {
    return makeNull(env);
  }

  bool isBuf = false;
  if (napi_is_buffer(env, args[0], &isBuf) != napi_ok || !isBuf) {
    return makeNull(env);
  }
  void* hwndData = nullptr;
  size_t hwndLen = 0;
  if (napi_get_buffer_info(env, args[0], &hwndData, &hwndLen) != napi_ok ||
      !hwndData || hwndLen < sizeof(HWND)) {
    return makeNull(env);
  }
  HWND destHwnd = *reinterpret_cast<HWND*>(hwndData);
  if (!destHwnd || !IsWindow(destHwnd)) {
    return makeNull(env);
  }

  std::string charName;
  if (!readUtf8Arg(env, args[1], charName)) {
    return makeNull(env);
  }

  FindCtx ctx;
  ctx.targetLower = toLower(utf8ToWide(charName));
  if (ctx.targetLower.empty()) {
    return makeNull(env);
  }
  EnumWindows(enumWinProc, reinterpret_cast<LPARAM>(&ctx));
  HWND sourceHwnd = ctx.exactMatch ? ctx.exactMatch : ctx.substringMatch;
  if (!sourceHwnd) {
    return makeNull(env);
  }

  HTHUMBNAIL thumb = nullptr;
  HRESULT hr = DwmRegisterThumbnail(destHwnd, sourceHwnd, &thumb);
  if (FAILED(hr) || !thumb) {
    return makeNull(env);
  }

  // Allocate an unused opaque 32-bit handle ID
  uint32_t handleId = g_nextThumbId++;
  if (handleId == 0) handleId = g_nextThumbId++;
  while (g_thumbnails.find(handleId) != g_thumbnails.end()) {
    handleId = g_nextThumbId++;
    if (handleId == 0) handleId = g_nextThumbId++;
  }
  g_thumbnails.emplace(handleId, thumb);

  SIZE srcSize = {0, 0};
  DwmQueryThumbnailSourceSize(thumb, &srcSize);

  napi_value res = nullptr;
  napi_create_object(env, &res);

  napi_value idVal = nullptr, wVal = nullptr, hVal = nullptr;
  napi_create_uint32(env, handleId, &idVal);
  napi_create_int32(env, srcSize.cx, &wVal);
  napi_create_int32(env, srcSize.cy, &hVal);
  napi_set_named_property(env, res, "id", idVal);
  napi_set_named_property(env, res, "width", wVal);
  napi_set_named_property(env, res, "height", hVal);
  return res;
}

napi_value UpdateThumbnail(napi_env env, napi_callback_info info) {
  size_t argc = 3;
  napi_value args[3] = {nullptr, nullptr, nullptr};
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc < 2) {
    return makeBool(env, false);
  }

  napi_valuetype idType = napi_undefined;
  uint32_t handleId = 0;
  if (napi_typeof(env, args[0], &idType) != napi_ok || idType != napi_number ||
      napi_get_value_uint32(env, args[0], &handleId) != napi_ok) {
    return makeBool(env, false);
  }

  auto it = g_thumbnails.find(handleId);
  if (it == g_thumbnails.end() || !it->second) {
    return makeBool(env, false);
  }
  HTHUMBNAIL thumb = it->second;

  int32_t dLeft = 0, dTop = 0, dRight = 0, dBottom = 0;
  if (!getIntProp(env, args[1], "left", dLeft) ||
      !getIntProp(env, args[1], "top", dTop) ||
      !getIntProp(env, args[1], "right", dRight) ||
      !getIntProp(env, args[1], "bottom", dBottom)) {
    return makeBool(env, false);
  }

  DWM_THUMBNAIL_PROPERTIES props = {};
  props.dwFlags = DWM_TNP_RECTDESTINATION | DWM_TNP_VISIBLE | DWM_TNP_OPACITY | DWM_TNP_SOURCECLIENTAREAONLY;
  props.fVisible = TRUE;
  props.opacity = 255;
  props.fSourceClientAreaOnly = TRUE;
  props.rcDestination.left = dLeft;
  props.rcDestination.top = dTop;
  props.rcDestination.right = dRight;
  props.rcDestination.bottom = dBottom;

  if (argc >= 3 && args[2]) {
    napi_valuetype srcType = napi_undefined;
    if (napi_typeof(env, args[2], &srcType) == napi_ok && srcType == napi_object) {
      int32_t sLeft = 0, sTop = 0, sRight = 0, sBottom = 0;
      if (getIntProp(env, args[2], "left", sLeft) &&
          getIntProp(env, args[2], "top", sTop) &&
          getIntProp(env, args[2], "right", sRight) &&
          getIntProp(env, args[2], "bottom", sBottom)) {
        props.dwFlags |= DWM_TNP_RECTSOURCE;
        props.rcSource.left = sLeft;
        props.rcSource.top = sTop;
        props.rcSource.right = sRight;
        props.rcSource.bottom = sBottom;
      }
    }
  }

  HRESULT hr = DwmUpdateThumbnailProperties(thumb, &props);
  return makeBool(env, SUCCEEDED(hr));
}

napi_value UnregisterThumbnail(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1] = {nullptr};
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) == napi_ok && argc >= 1) {
    napi_valuetype idType = napi_undefined;
    uint32_t handleId = 0;
    if (napi_typeof(env, args[0], &idType) == napi_ok && idType == napi_number &&
        napi_get_value_uint32(env, args[0], &handleId) == napi_ok) {
      auto it = g_thumbnails.find(handleId);
      if (it != g_thumbnails.end()) {
        if (it->second) DwmUnregisterThumbnail(it->second);
        g_thumbnails.erase(it);
      }
    }
  }
  return makeUndef(env);
}

napi_value FocusClient(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1] = {nullptr};
  bool ok = false;
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) == napi_ok && argc >= 1) {
    std::string charName;
    if (readUtf8Arg(env, args[0], charName)) {
      FindCtx ctx;
      ctx.targetLower = toLower(utf8ToWide(charName));
      if (!ctx.targetLower.empty()) {
        EnumWindows(enumWinProc, reinterpret_cast<LPARAM>(&ctx));
        HWND targetHwnd = ctx.exactMatch ? ctx.exactMatch : ctx.substringMatch;
        if (targetHwnd) {
          if (IsIconic(targetHwnd)) ShowWindow(targetHwnd, SW_RESTORE);
          HWND fg = GetForegroundWindow();
          DWORD fgThread = fg ? GetWindowThreadProcessId(fg, nullptr) : 0;
          DWORD curThread = GetCurrentThreadId();
          if (fgThread && fgThread != curThread) AttachThreadInput(curThread, fgThread, TRUE);
          BringWindowToTop(targetHwnd);
          SetForegroundWindow(targetHwnd);
          if (fgThread && fgThread != curThread) AttachThreadInput(curThread, fgThread, FALSE);
          ok = true;
        }
      }
    }
  }
  return makeBool(env, ok);
}

napi_value Init(napi_env env, napi_value exports) {
  napi_add_env_cleanup_hook(env, CleanupThumbnails, nullptr);
  napi_property_descriptor desc[] = {
    { "registerThumbnail", nullptr, RegisterThumbnail, nullptr, nullptr, nullptr, napi_default, nullptr },
    { "updateThumbnail", nullptr, UpdateThumbnail, nullptr, nullptr, nullptr, napi_default, nullptr },
    { "unregisterThumbnail", nullptr, UnregisterThumbnail, nullptr, nullptr, nullptr, napi_default, nullptr },
    { "focusClient", nullptr, FocusClient, nullptr, nullptr, nullptr, napi_default, nullptr }
  };
  napi_define_properties(env, exports, 4, desc);
  return exports;
}

}  // namespace

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)

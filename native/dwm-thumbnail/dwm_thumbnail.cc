#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <dwmapi.h>
#include <node_api.h>
#include <string>
#include <algorithm>
#include <cctype>

struct FindCtx {
  std::wstring targetLower;
  HWND found = nullptr;
};

static std::wstring toLower(const std::wstring& s) {
  std::wstring out = s;
  std::transform(out.begin(), out.end(), out.begin(), [](wchar_t c) { return towlower(c); });
  return out;
}

static BOOL CALLBACK enumWinProc(HWND hwnd, LPARAM lParam) {
  if (!IsWindowVisible(hwnd)) return TRUE;
  wchar_t buf[512];
  int len = GetWindowTextW(hwnd, buf, 512);
  if (len <= 0) return TRUE;
  std::wstring title = toLower(std::wstring(buf, len));
  auto* ctx = reinterpret_cast<FindCtx*>(lParam);
  std::wstring exact = L"eve - " + ctx->targetLower;
  if (title == exact || (title.rfind(L"eve - ", 0) == 0 && title.find(ctx->targetLower) != std::wstring::npos)) {
    ctx->found = hwnd;
    return FALSE;
  }
  return TRUE;
}

static std::wstring utf8ToWide(const std::string& s) {
  if (s.empty()) return L"";
  int len = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), nullptr, 0);
  std::wstring out(len, 0);
  MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), &out[0], len);
  return out;
}

static napi_value RegisterThumbnail(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value args[2];
  napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
  if (argc < 2) return nullptr;

  void* hwndData = nullptr;
  size_t hwndLen = 0;
  napi_get_buffer_info(env, args[0], &hwndData, &hwndLen);
  if (!hwndData || hwndLen < sizeof(HWND)) return nullptr;
  HWND destHwnd = *reinterpret_cast<HWND*>(hwndData);

  size_t strLen = 0;
  napi_get_value_string_utf8(env, args[1], nullptr, 0, &strLen);
  std::string charName(strLen, '\0');
  napi_get_value_string_utf8(env, args[1], &charName[0], strLen + 1, &strLen);

  FindCtx ctx;
  ctx.targetLower = toLower(utf8ToWide(charName));
  EnumWindows(enumWinProc, reinterpret_cast<LPARAM>(&ctx));
  if (!ctx.found) {
    napi_value nullVal;
    napi_get_null(env, &nullVal);
    return nullVal;
  }

  HTHUMBNAIL thumb = nullptr;
  HRESULT hr = DwmRegisterThumbnail(destHwnd, ctx.found, &thumb);
  if (FAILED(hr) || !thumb) {
    napi_value nullVal;
    napi_get_null(env, &nullVal);
    return nullVal;
  }

  SIZE srcSize = {0, 0};
  DwmQueryThumbnailSourceSize(thumb, &srcSize);

  napi_value res;
  napi_create_object(env, &res);

  napi_value idVal, wVal, hVal;
  napi_create_double(env, static_cast<double>(reinterpret_cast<uintptr_t>(thumb)), &idVal);
  napi_create_int32(env, srcSize.cx, &wVal);
  napi_create_int32(env, srcSize.cy, &hVal);
  napi_set_named_property(env, res, "id", idVal);
  napi_set_named_property(env, res, "width", wVal);
  napi_set_named_property(env, res, "height", hVal);
  return res;
}

static int32_t getIntProp(napi_env env, napi_value obj, const char* name) {
  napi_value v;
  napi_get_named_property(env, obj, name, &v);
  int32_t out = 0;
  napi_get_value_int32(env, v, &out);
  return out;
}

static napi_value UpdateThumbnail(napi_env env, napi_callback_info info) {
  size_t argc = 3;
  napi_value args[3];
  napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
  if (argc < 2) return nullptr;

  double idDbl = 0;
  napi_get_value_double(env, args[0], &idDbl);
  HTHUMBNAIL thumb = reinterpret_cast<HTHUMBNAIL>(static_cast<uintptr_t>(idDbl));
  if (!thumb) return nullptr;

  DWM_THUMBNAIL_PROPERTIES props = {};
  props.dwFlags = DWM_TNP_RECTDESTINATION | DWM_TNP_VISIBLE | DWM_TNP_OPACITY | DWM_TNP_SOURCECLIENTAREAONLY;
  props.fVisible = TRUE;
  props.opacity = 255;
  props.fSourceClientAreaOnly = TRUE;
  props.rcDestination.left = getIntProp(env, args[1], "left");
  props.rcDestination.top = getIntProp(env, args[1], "top");
  props.rcDestination.right = getIntProp(env, args[1], "right");
  props.rcDestination.bottom = getIntProp(env, args[1], "bottom");

  if (argc >= 3) {
    napi_valuetype t;
    napi_typeof(env, args[2], &t);
    if (t == napi_object) {
      props.dwFlags |= DWM_TNP_RECTSOURCE;
      props.rcSource.left = getIntProp(env, args[2], "left");
      props.rcSource.top = getIntProp(env, args[2], "top");
      props.rcSource.right = getIntProp(env, args[2], "right");
      props.rcSource.bottom = getIntProp(env, args[2], "bottom");
    }
  }

  HRESULT hr = DwmUpdateThumbnailProperties(thumb, &props);
  napi_value ok;
  napi_get_boolean(env, SUCCEEDED(hr), &ok);
  return ok;
}

static napi_value UnregisterThumbnail(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1];
  napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
  if (argc >= 1) {
    double idDbl = 0;
    napi_get_value_double(env, args[0], &idDbl);
    HTHUMBNAIL thumb = reinterpret_cast<HTHUMBNAIL>(static_cast<uintptr_t>(idDbl));
    if (thumb) DwmUnregisterThumbnail(thumb);
  }
  napi_value undef;
  napi_get_undefined(env, &undef);
  return undef;
}

static napi_value FocusClient(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1];
  napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
  bool ok = false;
  if (argc >= 1) {
    size_t strLen = 0;
    napi_get_value_string_utf8(env, args[0], nullptr, 0, &strLen);
    std::string charName(strLen, '\0');
    napi_get_value_string_utf8(env, args[0], &charName[0], strLen + 1, &strLen);
    FindCtx ctx;
    ctx.targetLower = toLower(utf8ToWide(charName));
    EnumWindows(enumWinProc, reinterpret_cast<LPARAM>(&ctx));
    if (ctx.found) {
      if (IsIconic(ctx.found)) ShowWindow(ctx.found, SW_RESTORE);
      HWND fg = GetForegroundWindow();
      DWORD fgThread = fg ? GetWindowThreadProcessId(fg, nullptr) : 0;
      DWORD curThread = GetCurrentThreadId();
      if (fgThread && fgThread != curThread) AttachThreadInput(curThread, fgThread, TRUE);
      BringWindowToTop(ctx.found);
      SetForegroundWindow(ctx.found);
      if (fgThread && fgThread != curThread) AttachThreadInput(curThread, fgThread, FALSE);
      ok = true;
    }
  }
  napi_value res;
  napi_get_boolean(env, ok, &res);
  return res;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor desc[] = {
    { "registerThumbnail", nullptr, RegisterThumbnail, nullptr, nullptr, nullptr, napi_default, nullptr },
    { "updateThumbnail", nullptr, UpdateThumbnail, nullptr, nullptr, nullptr, napi_default, nullptr },
    { "unregisterThumbnail", nullptr, UnregisterThumbnail, nullptr, nullptr, nullptr, napi_default, nullptr },
    { "focusClient", nullptr, FocusClient, nullptr, nullptr, nullptr, napi_default, nullptr }
  };
  napi_define_properties(env, exports, 4, desc);
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)

typedef void *HWND;
typedef const unsigned short *LPCWSTR;
typedef unsigned int UINT;
__declspec(dllimport) int __stdcall MessageBoxW(HWND, LPCWSTR, LPCWSTR, UINT);
__declspec(dllimport) void __stdcall ExitProcess(UINT);

void entry(void) {
    MessageBoxW(0,
        L"이 창이 보이면 exe 파일의 전송과 실행이 모두 됩니다.\n\n"
        L"이 프로그램은 이 안내창만 띄우고 종료합니다.\n"
        L"(파일 읽기·쓰기, 네트워크 접속 없음)",
        L"내부망 전송 테스트",
        0x40);
    ExitProcess(0);
}

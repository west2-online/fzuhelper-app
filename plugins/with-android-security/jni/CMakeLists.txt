cmake_minimum_required(VERSION 3.22.1)
project(appmodules)

set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

# 此目录不放置 .cpp 文件，让 RN 使用默认的 OnLoad.cpp 和自动链接机制。
include(${REACT_ANDROID_DIR}/cmake-utils/ReactNative-application.cmake)
add_subdirectory(security)
add_dependencies(appmodules fzuhelper_security)

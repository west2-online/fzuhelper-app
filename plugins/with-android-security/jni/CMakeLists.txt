cmake_minimum_required(VERSION 3.22.1)
project(appmodules)

# No .cpp in this directory: RN uses its default OnLoad.cpp and autolinking.
include(${REACT_ANDROID_DIR}/cmake-utils/ReactNative-application.cmake)
add_subdirectory(security)
add_dependencies(appmodules fzuhelper_security)

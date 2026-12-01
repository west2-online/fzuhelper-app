cmake_minimum_required(VERSION 3.22.1)
project(fzuhelper_security)

# 单独配置此库时也导出编译数据库。
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

if(NOT CMAKE_BUILD_TYPE STREQUAL "Debug" AND NOT FZU_SECURITY_CERTIFICATES)
    message(FATAL_ERROR "Android security needs a release signing certificate. Configure the release keystore or ANDROID_SIGNING_CERT_SHA256.")
endif()
if(NOT FZU_SECURITY_PACKAGE)
    message(FATAL_ERROR "Android security needs the application ID.")
endif()

string(SHA256 FZU_SECURITY_HASH "${FZU_SECURITY_PACKAGE}|${FZU_SECURITY_CERTIFICATES}|${CMAKE_BUILD_TYPE}")
string(SUBSTRING "${FZU_SECURITY_HASH}" 0 8 FZU_SECURITY_STRING_KEY)
configure_file(security_config.h.in security_config.h @ONLY)

add_library(fzuhelper_security SHARED security.cpp sha256.cpp)

set(FZU_SECURITY_COMPILE_COMMANDS_DIR "" CACHE PATH "Stable directory for exported compilation databases")
if(FZU_SECURITY_COMPILE_COMMANDS_DIR)
    # 编译数据库在 CMake 生成阶段写入，因此在构建时复制。
    # 按构建类型和 ABI 分别存放，避免并发构建相互覆盖。
    set(FZU_SECURITY_COMPILE_COMMANDS_OUTPUT
        "${FZU_SECURITY_COMPILE_COMMANDS_DIR}/${CMAKE_BUILD_TYPE}/${ANDROID_ABI}/compile_commands.json")
    get_filename_component(FZU_SECURITY_COMPILE_COMMANDS_PARENT "${FZU_SECURITY_COMPILE_COMMANDS_OUTPUT}" DIRECTORY)
    add_custom_target(fzuhelper_security_compile_commands ALL
        COMMAND "${CMAKE_COMMAND}" -E make_directory "${FZU_SECURITY_COMPILE_COMMANDS_PARENT}"
        COMMAND "${CMAKE_COMMAND}" -E copy_if_different
            "${CMAKE_BINARY_DIR}/compile_commands.json" "${FZU_SECURITY_COMPILE_COMMANDS_OUTPUT}"
        DEPENDS "${CMAKE_BINARY_DIR}/compile_commands.json"
        BYPRODUCTS "${FZU_SECURITY_COMPILE_COMMANDS_OUTPUT}"
        COMMENT "Exporting Android compilation database to a stable directory"
        VERBATIM
    )
    # Gradle 可能只构建指定的库目标，因此需要显式添加依赖。
    add_dependencies(fzuhelper_security fzuhelper_security_compile_commands)
endif()

target_include_directories(fzuhelper_security PRIVATE ${CMAKE_CURRENT_BINARY_DIR} ${CMAKE_CURRENT_SOURCE_DIR})
target_compile_features(fzuhelper_security PRIVATE cxx_std_20)
target_compile_definitions(fzuhelper_security PRIVATE FZU_SECURITY_ENFORCE=$<IF:$<CONFIG:Debug>,0,1>)
target_compile_options(fzuhelper_security PRIVATE -Wall -Wextra -Werror -fvisibility=hidden -fvisibility-inlines-hidden -fstack-protector-strong "$<$<NOT:$<CONFIG:Debug>>:-g0>")
# 禁用跨编译单元优化，保留基于 volatile 的运行时字符串解码。
set_target_properties(fzuhelper_security PROPERTIES INTERPROCEDURAL_OPTIMIZATION FALSE)
target_link_libraries(fzuhelper_security PRIVATE log)
target_link_options(fzuhelper_security PRIVATE -Wl,-z,relro,-z,now -Wl,-z,max-page-size=16384 "-Wl,--version-script=${CMAKE_CURRENT_SOURCE_DIR}/exports.map")
set_property(TARGET fzuhelper_security APPEND PROPERTY LINK_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/exports.map")

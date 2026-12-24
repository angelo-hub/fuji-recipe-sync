project(NitroFujiLink)
cmake_minimum_required(VERSION 3.9.0)

set (PACKAGE_NAME NitroFujiLink)
set (CMAKE_CXX_STANDARD 20)

# No C++ of our own: the Hybrid Object is Kotlin. This library holds the
# Nitrogen-generated JNI bridge and registers it with Nitro on load.
add_library(${PACKAGE_NAME} SHARED
            src/main/cpp/cpp-adapter.cpp
)

# Add Nitrogen specs :)
include(${CMAKE_SOURCE_DIR}/../nitrogen/generated/android/NitroFujiLink+autolinking.cmake)

include_directories("src/main/cpp")

find_library(LOG_LIB log)

target_link_libraries(
        ${PACKAGE_NAME}
        ${LOG_LIB}
        android
)
